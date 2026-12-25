/**
 * One SMTP delivery through nodemailer over a fresh connection to the configured server. The message carries text and
 * attachments whose bytes the caller read; file and URL content is refused, so nodemailer reads no file and opens no
 * connection but the one to the SMTP server. nodemailer
 * loads at the first delivery, so a Host that never sends, and the WebWorker preview, which has no DNS or sendmail
 * modules, never load it.
 */

import type { SmtpSettings } from './config.ts'
import type { EmailContent } from './message.ts'

/** The outcome of one SMTP exchange. */
export type SmtpOutcome =
  | { readonly kind: 'sent' }
  /** The exchange failed, or the server refused a recipient; `reason` carries nodemailer's code and the server reply. */
  | { readonly kind: 'failed'; readonly reason: string }

/** The account a delivery signs in with. */
export interface SmtpAccount {
  readonly user: string
  readonly pass: string
}

/** Display name of the sender. */
const SENDER_NAME = 'Harness'

/**
 * Describe a failure with its code; a nodemailer code names the failed SMTP stage.
 * @param error - the rejection.
 * @returns `<code>: <message>`, the message alone when the failure carries no string code, or the value as text.
 */
export function errorReason(error: unknown): string {
  if (!(error instanceof Error)) return String(error)
  const code = 'code' in error && typeof error.code === 'string' ? error.code : undefined
  return code === undefined ? error.message : `${code}: ${error.message}`
}

/**
 * Send one email to every recipient the settings name.
 * @param settings - the server, the sender, and the recipients in `to`, read when the delivery started.
 * @param account - the account and password to sign in with, or undefined to send without signing in.
 * @param email - subject, text, and attachments.
 * @param signal - aborts the exchange and closes the connection.
 * @returns whether the server accepted the message for every recipient.
 */
export async function sendEmail(
  settings: SmtpSettings, account: SmtpAccount | undefined, email: EmailContent, signal: AbortSignal,
): Promise<SmtpOutcome> {
  const { createTransport } = await import('nodemailer')
  const transport = createTransport({
    host: settings.host,
    port: settings.port,
    secure: settings.security === 'tls',
    requireTLS: settings.security === 'starttls',
    ignoreTLS: settings.security === 'none',
    ...account === undefined ? {} : { auth: { user: account.user, pass: account.pass } },
    connectionTimeout: settings.timeoutMs,
    greetingTimeout: settings.timeoutMs,
    socketTimeout: settings.timeoutMs,
    dnsTimeout: settings.timeoutMs,
    disableFileAccess: true,
    disableUrlAccess: true,
    logger: false,
  })
  try {
    const info = await transport.sendMail({
      from: { name: SENDER_NAME, address: settings.from },
      to: [...settings.to],
      subject: email.subject,
      text: email.text,
      attachments: email.attachments.map(attachment => ({
        filename: attachment.filename,
        content: Buffer.from(attachment.content.buffer, attachment.content.byteOffset, attachment.content.byteLength),
      })),
      // RFC 3834: an automatic message, so out-of-office responders do not answer it.
      headers: { 'Auto-Submitted': 'auto-generated' },
      signal,
    })
    if (info.rejected.length > 0) return { kind: 'failed', reason: `the server refused ${info.rejected.join(', ')}` }
    return { kind: 'sent' }
  } catch (error: unknown) {
    return { kind: 'failed', reason: errorReason(error) }
  } finally {
    transport.close()
  }
}
