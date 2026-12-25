/** Wire types shared by the email-notifications Host routes and the browser plugin. */

import type { SessionId } from '@deepseek-ai/dsh-session/types'

/** Whether result emails are on, whether one conversation sends them, and to whom. */
export interface EmailSubscriptionState {
  /** Whether Settings has result emails switched on with a server and a sender. */
  readonly enabled: boolean
  /** Whether the conversation emails the result of each later turn. */
  readonly subscribed: boolean
  /**
   * The addresses the conversation's emails go to: its own recipients, else the default recipients from Settings,
   * which may be none.
   */
  readonly recipients: readonly string[]
}

/**
 * Request switching result emails on for one conversation, or replacing its recipients while it is on, or switching
 * them off. A switch-on without `recipients` uses the default recipients from Settings at each delivery.
 */
export type EmailSubscribeRequest =
  | { readonly sessionId: SessionId; readonly subscribed: true; readonly recipients?: readonly string[] }
  | { readonly sessionId: SessionId; readonly subscribed: false }

/**
 * Why an email was not delivered: the saved settings name no server or sender; the email had no recipient; the
 * password could not be read from the credential store; or the SMTP exchange failed or the server refused a recipient.
 */
export type EmailFailureCode = 'EMAIL_SETTINGS_INCOMPLETE' | 'EMAIL_NO_RECIPIENTS' | 'EMAIL_PASSWORD_UNAVAILABLE' | 'EMAIL_SMTP_FAILED'

/** What an email reported: the end of a turn, or the test sent from Settings. */
export type EmailKind = 'turn' | 'test'

/** The outcome of one delivery attempt. */
export type EmailDelivery =
  | {
    readonly outcome: 'sent'
    readonly kind: EmailKind
    /** ISO 8601 instant the server accepted the message. */
    readonly at: string
  }
  | {
    readonly outcome: 'failed'
    readonly kind: EmailKind
    /** ISO 8601 instant the attempt failed. */
    readonly at: string
    readonly code: EmailFailureCode
    /** English detail for the operator, such as the SMTP server's reply. */
    readonly reason: string
  }

/** The latest delivery attempt since the plugin started, or null before the first one. */
export interface EmailStatusResponse {
  readonly latest: EmailDelivery | null
}

/** The outcome of the test email. */
export interface EmailTestResponse {
  readonly delivery: EmailDelivery
}
