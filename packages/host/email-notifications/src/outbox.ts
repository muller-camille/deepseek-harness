/**
 * Background delivery: each email is one tracked task that resolves the password, sends, logs, and records the
 * outcome for Settings. A failed delivery never reaches the turn that caused it. Closing aborts the exchanges in flight
 * and waits for every task to settle.
 */

import type { Context } from '@deepseek-ai/cordis'
import { credentialRef, resolveCredentialRef } from '@deepseek-ai/dsh-credentials'
import type { SmtpSettings } from './config.ts'
import { errorReason, sendEmail, type SmtpAccount } from './mailer.ts'
import type { EmailContent } from './message.ts'
import type { EmailDelivery, EmailFailureCode, EmailKind } from './types.ts'

/** The account a delivery signs in with, none for a delivery without sign-in, or why its password could not be read. */
type AccountRead =
  | { readonly kind: 'read'; readonly account: SmtpAccount | undefined }
  | { readonly kind: 'failed'; readonly reason: string }

/** One email to deliver. */
export interface Delivery {
  readonly kind: EmailKind
  /** What the log calls the email, such as `the result of turn 2 of <session id>`. */
  readonly label: string
  /** The server, account, and sender, read when the delivery was requested, with this email's recipients in `to`. */
  readonly settings: SmtpSettings
  /**
   * Build the email.
   * @param signal - aborted when the outbox closes.
   * @returns the email, or undefined to send nothing.
   */
  readonly compose: (signal: AbortSignal) => Promise<EmailContent | undefined>
}

/** Owns the deliveries in flight and the latest outcome since the plugin started. */
export class Outbox {
  private latestDelivery: EmailDelivery | null = null
  private readonly pending = new Set<Promise<unknown>>()
  private readonly lifetime = new AbortController()

  /**
   * @param ctx - plugin context that supplies the credential store and the log.
   * @param now - clock for the recorded instants.
   */
  constructor(private readonly ctx: Context, private readonly now: () => Date = () => new Date()) {}

  /**
   * The latest delivery attempt.
   * @returns its outcome, or null before the first attempt since the plugin started.
   */
  latest(): EmailDelivery | null {
    return this.latestDelivery
  }

  /**
   * Record a delivery that failed before any SMTP exchange.
   * @param kind - what the email reported.
   * @param code - why it was not sent.
   * @param reason - English detail.
   * @returns the recorded outcome.
   */
  refuse(kind: EmailKind, code: EmailFailureCode, reason: string): EmailDelivery {
    const delivery: EmailDelivery = { outcome: 'failed', kind, at: this.now().toISOString(), code, reason }
    this.latestDelivery = delivery
    return delivery
  }

  /**
   * Deliver one email in the background. Nothing is thrown: a failed delivery is logged and recorded, and a failure to
   * compose the email is logged.
   * @param delivery - the email and its settings.
   * @returns the outcome once the attempt settles, or undefined when nothing was sent because the email composed to
   * nothing, composing failed, or the outbox closed.
   */
  deliver(delivery: Delivery): Promise<EmailDelivery | undefined> {
    if (this.closed()) return Promise.resolve(undefined)
    const task = this.attempt(delivery).catch((error: unknown) => {
      // Composing reads in-process values and loading nodemailer reads an installed package, so a failure here is a
      // defect: nothing was sent and nothing is recorded.
      this.ctx.logger.error('email-notifications: could not prepare %s', delivery.label, error)
      return undefined
    })
    this.pending.add(task)
    void task.finally(() => { this.pending.delete(task) })
    return task
  }

  /**
   * Abort the exchanges in flight and wait until every delivery settles.
   * @returns after the last delivery settles.
   */
  async close(): Promise<void> {
    this.lifetime.abort()
    await Promise.allSettled([...this.pending])
  }

  private async attempt(delivery: Delivery): Promise<EmailDelivery | undefined> {
    if (delivery.settings.to.length === 0) {
      return this.failed(delivery, 'EMAIL_NO_RECIPIENTS', 'there is no recipient to send it to')
    }
    const email = await delivery.compose(this.lifetime.signal)
    if (email === undefined || this.closed()) return undefined
    const access = await this.account(delivery.settings)
    if (access.kind === 'failed') return this.failed(delivery, 'EMAIL_PASSWORD_UNAVAILABLE', access.reason)
    const outcome = await sendEmail(delivery.settings, access.account, email, this.lifetime.signal)
    // A delivery the plugin's unload cut short is neither a success nor a failure of the settings.
    if (this.closed()) return undefined
    if (outcome.kind === 'failed') return this.failed(delivery, 'EMAIL_SMTP_FAILED', outcome.reason)
    this.ctx.logger.info('email-notifications: emailed %s to %d recipient(s)', delivery.label, delivery.settings.to.length)
    this.latestDelivery = { outcome: 'sent', kind: delivery.kind, at: this.now().toISOString() }
    return this.latestDelivery
  }

  /** Whether the outbox closed; read again after each await, since close can run meanwhile. */
  private closed(): boolean {
    return this.lifetime.signal.aborted
  }

  private failed(delivery: Delivery, code: EmailFailureCode, reason: string): EmailDelivery {
    this.ctx.logger.warn('email-notifications: could not email %s: %s', delivery.label, reason)
    return this.refuse(delivery.kind, code, reason)
  }

  private async account(settings: SmtpSettings): Promise<AccountRead> {
    const user = settings.username
    if (user === undefined) return { kind: 'read', account: undefined }
    const reference = settings.passwordEnv
    let pass: string | undefined
    try {
      pass = await resolveCredentialRef(this.ctx, credentialRef(reference))
    } catch (error: unknown) {
      return { kind: 'failed', reason: `the credential reference ${reference} could not be read: ${errorReason(error)}` }
    }
    return pass === undefined
      ? { kind: 'failed', reason: `the credential reference ${reference} holds no value` }
      : { kind: 'read', account: { user, pass } }
  }
}
