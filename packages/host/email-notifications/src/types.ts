/** Wire types shared by the email-notifications Host routes and the browser plugin. */

import type { SessionId } from '@deepseek-ai/dsh-session/types'

/** Whether result emails are on, and whether one conversation sends them. */
export interface EmailSubscriptionState {
  /** Whether Settings has result emails switched on with a server, a sender, and a recipient. */
  readonly enabled: boolean
  /** Whether the conversation emails the result of each later turn. */
  readonly subscribed: boolean
}

/** Request switching result emails on or off for one conversation. */
export interface EmailSubscribeRequest {
  readonly sessionId: SessionId
  readonly subscribed: boolean
}

/**
 * Why an email was not delivered: the saved settings name no server, sender, or recipient; the password could not be
 * read from the credential store; or the SMTP exchange failed or the server refused a recipient.
 */
export type EmailFailureCode = 'EMAIL_SETTINGS_INCOMPLETE' | 'EMAIL_PASSWORD_UNAVAILABLE' | 'EMAIL_SMTP_FAILED'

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
