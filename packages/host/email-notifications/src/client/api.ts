/** Browser calls to the email-notifications Host routes; document-relative routes resolve against the page. */

import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { EMAIL_SESSION_ROUTE, EMAIL_STATUS_ROUTE, EMAIL_SUBSCRIBE_ROUTE, EMAIL_TEST_ROUTE } from '../routes.ts'
import type { EmailStatusResponse, EmailSubscribeRequest, EmailSubscriptionState, EmailTestResponse } from '../types.ts'

/** HTTP carrier for the routes. */
export type Fetch = (input: string | URL, init?: RequestInit) => Promise<Response>

/** The routes this plugin's browser half calls. Each call resolves undefined when the Host refused it. */
export class EmailNotificationsApi {
  /** @param fetcher - HTTP carrier; the default is the page's `fetch`. */
  constructor(private readonly fetcher: Fetch = (input, init) => fetch(input, init)) {}

  /**
   * Read whether result emails are on and whether one conversation sends them.
   * @param sessionId - the conversation.
   * @param signal - cancels the request.
   * @returns the state, or undefined when the Host refused the request.
   */
  async subscription(sessionId: SessionId, signal: AbortSignal): Promise<EmailSubscriptionState | undefined> {
    const response = await this.fetcher(`${EMAIL_SESSION_ROUTE}?${new URLSearchParams({ sessionId }).toString()}`, { signal })
    return response.ok ? await response.json() as EmailSubscriptionState : undefined
  }

  /**
   * Switch result emails on or off for one conversation.
   * @param request - the conversation and whether it should send results.
   * @returns the state after the change, or undefined when the Host refused it.
   */
  async subscribe(request: EmailSubscribeRequest): Promise<EmailSubscriptionState | undefined> {
    const response = await this.fetcher(EMAIL_SUBSCRIBE_ROUTE, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(request),
    })
    return response.ok ? await response.json() as EmailSubscriptionState : undefined
  }

  /**
   * Read the latest delivery attempt.
   * @returns the Host's answer, or undefined when it refused the request.
   */
  async status(): Promise<EmailStatusResponse | undefined> {
    const response = await this.fetcher(EMAIL_STATUS_ROUTE)
    return response.ok ? await response.json() as EmailStatusResponse : undefined
  }

  /**
   * Send a test email with the saved settings.
   * @returns the delivery outcome, or undefined when the Host refused the request.
   */
  async test(): Promise<EmailTestResponse | undefined> {
    const response = await this.fetcher(EMAIL_TEST_ROUTE, { method: 'POST' })
    return response.ok ? await response.json() as EmailTestResponse : undefined
  }
}
