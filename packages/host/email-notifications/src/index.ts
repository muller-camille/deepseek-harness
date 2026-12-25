/**
 * Result emails for the Web UI, composed into every Web profile and off until `enabled` is true. A conversation the
 * owner switches on from its menu, with its own recipients, emails the answer, or the error, each time one of its turns
 * ends, with the files the turn delivered attached while they fit in the attachment limit; a turn the user stopped
 * sends nothing. While emails are off, nothing is sent and the menu actions are hidden. Every email goes to the SMTP
 * server the settings name, over a fresh connection, and nowhere else. A failed delivery is logged and shown in
 * Settings and never affects the turn. The volatile settings apply at once.
 */

import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-workspace-files'
import { brandString } from '@deepseek-ai/dsh-brand'
import type {} from '@deepseek-ai/dsh-client-connection'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type {} from '@deepseek-ai/dsh-session-title'
import type {} from '@deepseek-ai/dsh-storage-domain'
import { z } from 'zod'
import { activeSettings, smtpSettings, type Config } from './config.ts'
import { readDelivered } from './attachments.ts'
import { testEmail, turnEmail, type EmailFormat, type TurnResult } from './message.ts'
import { Outbox } from './outbox.ts'
import { EMAIL_SESSION_PATH, EMAIL_STATUS_PATH, EMAIL_SUBSCRIBE_PATH, EMAIL_TEST_PATH } from './routes.ts'
import { EMAIL_NOTIFICATIONS_DOMAIN, recipientsSchema, SubscriptionRegistry } from './store.ts'
import { TurnWatcher, type FinishedTurn } from './turns.ts'
import type { EmailStatusResponse, EmailSubscriptionState, EmailTestResponse } from './types.ts'

export type * from './types.ts'
export { Config } from './config.ts'

export const name = 'email-notifications'
export const inject = ['connection', 'credentials', 'storageDomain']

const sessionIdSchema = z.string().min(1).max(512)

const subscribeSchema = z.discriminatedUnion('subscribed', [
  z.object({ sessionId: sessionIdSchema, subscribed: z.literal(true), recipients: recipientsSchema.optional() }).strict(),
  z.object({ sessionId: sessionIdSchema, subscribed: z.literal(false) }).strict(),
])

function json(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  })
}

async function bodyOf(request: Request): Promise<unknown> {
  const text = await request.text()
  try {
    const value: unknown = JSON.parse(text)
    return value
  } catch (error: unknown) {
    // JSON.parse of a string throws only SyntaxError: the body is not JSON, which the schema then refuses.
    void error
    return undefined
  }
}

/**
 * Open the subscription store, watch turn endings, and register the owner routes.
 * @param ctx - plugin scope carrying the Connection, the credential store, and domain storage.
 * @param config - resolved result-email policy.
 */
export async function apply(ctx: Context, config: Config): Promise<void> {
  const domain = await ctx.storageDomain.open(EMAIL_NOTIFICATIONS_DOMAIN)
  ctx.effect(() => () => domain.close(), 'email-notifications: subscription store')
  const subscriptions = new SubscriptionRegistry(domain.table('subscriptions'))
  const outbox = new Outbox(ctx)
  ctx.effect(() => () => outbox.close(), 'email-notifications: deliveries in flight')
  const format = (): EmailFormat => ({
    linkBaseUrl: config.linkBaseUrl.get(), maxAnswerChars: config.maxAnswerChars, maxAttachmentBytes: config.maxAttachmentBytes,
  })
  const state = (sessionId: SessionId): EmailSubscriptionState => {
    const record = subscriptions.get(sessionId)
    return {
      enabled: activeSettings(config) !== undefined, subscribed: record !== undefined,
      recipients: record?.recipients ?? config.to.get(),
    }
  }

  /** Email one finished turn with the settings, the recipients, and the format current when it ended. */
  const report = (turn: FinishedTurn): void => {
    const settings = activeSettings(config)
    if (settings === undefined) return
    const chosen = format()
    void outbox.deliver({
      kind: 'turn', label: `the result of turn ${String(turn.turn)} of ${turn.session.id}`,
      settings: { ...settings, to: subscriptions.get(turn.session.id)?.recipients ?? settings.to },
      compose: async (signal) => {
        const content = await turn.read()
        let result: TurnResult
        if (turn.outcome.kind === 'failed') {
          result = turn.outcome
        } else if (content.kind === 'unread') {
          result = { ...turn.outcome, answer: { kind: 'unread' } }
        } else if (!content.modelCalled) {
          return undefined
        } else {
          result = { ...turn.outcome, answer: content.answer === undefined ? { kind: 'silent' } : { kind: 'text', text: content.answer } }
        }
        const delivered = content.kind === 'read' ? content.delivered : []
        const files = await readDelivered(ctx.get('workspaceFiles'), turn.session.id, delivered, chosen.maxAttachmentBytes, signal)
        const title = ctx.get('sessionTitle')?.get(turn.session)?.title
        return { ...turnEmail({ title, result, endedAt: turn.endedAt, files: files.outcomes }, chosen), attachments: files.attachments }
      },
    })
  }
  new TurnWatcher(ctx, { subscribed: sessionId => subscriptions.get(sessionId) !== undefined, finished: report }).start()

  ctx.connection.fetch.register({
    path: EMAIL_SESSION_PATH,
    methods: ['GET'],
    requestBody: 'buffered',
    fetch: (request) => {
      const parsed = sessionIdSchema.safeParse(new URL(request.url).searchParams.get('sessionId'))
      if (!parsed.success) return Promise.resolve(json({ error: 'invalid conversation' }, 400))
      return Promise.resolve(json(state(brandString<SessionId>(parsed.data))))
    },
  })
  ctx.connection.fetch.register({
    path: EMAIL_SUBSCRIBE_PATH,
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: async (request) => {
      const parsed = subscribeSchema.safeParse(await bodyOf(request))
      if (!parsed.success) return json({ error: 'invalid subscribe request' }, 400)
      const sessionId = brandString<SessionId>(parsed.data.sessionId)
      if (parsed.data.subscribed) await subscriptions.subscribe(sessionId, parsed.data.recipients)
      else await subscriptions.unsubscribe(sessionId)
      return json(state(sessionId))
    },
  })
  ctx.connection.fetch.register({
    path: EMAIL_STATUS_PATH,
    methods: ['GET'],
    requestBody: 'buffered',
    fetch: () => Promise.resolve(json({ latest: outbox.latest() } satisfies EmailStatusResponse)),
  })
  ctx.connection.fetch.register({
    path: EMAIL_TEST_PATH,
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: async () => {
      const settings = smtpSettings(config)
      if (settings === undefined) {
        const delivery = outbox.refuse('test', 'EMAIL_SETTINGS_INCOMPLETE', 'the saved settings name no SMTP server or sender')
        return json({ delivery } satisfies EmailTestResponse)
      }
      const chosen = format()
      const delivery = await outbox.deliver({
        kind: 'test', label: 'the test email', settings,
        compose: () => Promise.resolve({ ...testEmail(Date.now(), chosen), attachments: [] }),
      })
      return delivery === undefined ? json({ error: 'email notifications are stopping' }, 503) : json({ delivery } satisfies EmailTestResponse)
    },
  })
}
