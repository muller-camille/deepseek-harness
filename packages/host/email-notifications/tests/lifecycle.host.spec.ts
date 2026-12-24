/** The plugin over real services: routes, turn emails, live settings changes, failures, and unload. */
import { describe, expect, it, vi } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import { createLiveSession } from '@deepseek-ai/dsh-agent-loop-testkit'
import * as Connection from '@deepseek-ai/dsh-client-connection'
import CredentialsLocal from '@deepseek-ai/dsh-credentials-local'
import WebServer from '@deepseek-ai/dsh-host-webserver'
import { SessionId, type Session, type TurnEndReason } from '@deepseek-ai/dsh-session'
import * as Email from '../src/index.ts'
import type { EmailStatusResponse, EmailSubscriptionState, EmailTestResponse } from '../src/types.ts'
import { appendAssistant, credentialDocument, mountSessions, mountStorage, rootContext, temporaryDirectory, writeVolatile } from './harness.ts'
import { startSmtpServer, type SmtpServerOptions } from './smtp.ts'

const ERROR = { message: 'The model service is unavailable.', code: 'UNAVAILABLE' }

/**
 * Start the Web server, Connection, credentials, storage, and Sessions, then the plugin.
 * @param input - the policy, given the SMTP server's port.
 * @param server - the SMTP server's behavior.
 */
async function start(input: (port: number) => Record<string, unknown>, server: SmtpServerOptions = {}) {
  const root = await temporaryDirectory('dsh-email-life-')
  const smtp = await startSmtpServer(server)
  const ctx = rootContext()
  await ctx.plugin(WebServer, { host: '127.0.0.1', port: 0 })
  await ctx.plugin(Connection).await()
  ctx.connection.authentication.register({ authenticate: () => ctx.connection.browserPeer })
  await ctx.plugin(CredentialsLocal, { path: await credentialDocument(root, { SMTP_PASSWORD: 'smtp-secret' }), watch: false }).await()
  await mountStorage(ctx, root)
  await mountSessions(ctx)
  ctx.provide('sessionTitle', { get: (session: Session) => session.id === SessionId('watched') ? { title: 'Release plan' } : undefined } as never)
  const config = Email.Config(input(smtp.port))
  const fiber = ctx.plugin({ name: 'email-under-test', inject: Email.inject, apply: (scope: Context) => Email.apply(scope, config) })
  await fiber.await()
  const origin = ctx.webServer.getOrigin()
  const api = (path: string, init?: RequestInit) => fetch(`${origin}/api/email-notifications.${path}`, init)
  const subscribe = async (sessionId: string, subscribed: boolean) => api('subscribe', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sessionId, subscribed }),
  })
  const state = async (sessionId: string) => await (await api(`session?sessionId=${sessionId}`)).json() as EmailSubscriptionState
  const status = async () => (await (await api('status')).json() as EmailStatusResponse).latest
  const test = async () => (await (await api('test', { method: 'POST' })).json() as EmailTestResponse).delivery
  const session = (id: string): Promise<Session> => createLiveSession(ctx, { id: SessionId(id) })
  return { ctx, config, fiber, smtp, api, subscribe, state, status, test, session }
}

function enabled(port: number) {
  return { enabled: true, host: '127.0.0.1', port, security: 'none', from: 'harness@example.test', to: ['owner@example.test'], linkBaseUrl: 'http://127.0.0.1:8080/' }
}

let turns = 0

/** Run one turn: start, optional answer, end. */
function turn(session: Session, reason: TurnEndReason = { kind: 'completed' }, answer?: string): void {
  turns += 1
  session.append('turn/start', { turn: turns })
  if (answer !== undefined) appendAssistant(session, turns, [answer])
  session.append('turn/end', { turn: turns, reason })
}

describe('email-notifications plugin', () => {
  it('emails the result of each turn of a conversation switched on, and nothing for stopped turns or other conversations', async () => {
    const b = await start(enabled)
    expect(await b.state('watched')).toEqual({ enabled: true, subscribed: false })
    expect(await (await b.subscribe('watched', true)).json()).toEqual({ enabled: true, subscribed: true })
    expect(await b.state('watched')).toEqual({ enabled: true, subscribed: true })
    const watched = await b.session('watched')
    const other = await b.session('other')

    turn(other, { kind: 'completed' }, 'Not watched.')
    turn(watched, { kind: 'completed' }, 'All set: the site builds.')
    await expect.poll(() => b.smtp.messages.length).toBe(1)
    const [answered] = b.smtp.messages
    expect(answered).toMatchObject({ from: 'harness@example.test', to: ['owner@example.test'], subject: 'Harness: Release plan — answered' })
    expect(answered?.text).toContain('All set: the site builds.\n\n-- \nConversation: Release plan\nEnded: ')
    expect(answered?.text).toContain('Open Harness: http://127.0.0.1:8080/')
    await expect.poll(() => b.status()).toMatchObject({ outcome: 'sent', kind: 'turn' })

    turn(watched, { kind: 'aborted', reason: { kind: 'user' } }, 'Half an answer')
    turn(watched, { kind: 'error', error: ERROR })
    await expect.poll(() => b.smtp.messages.length).toBe(2)
    expect(b.smtp.messages[1]).toMatchObject({ subject: 'Harness: Release plan — failed' })
    expect(b.smtp.messages[1]?.text).toContain(`The turn failed: ${ERROR.message}`)

    // A turn whose input was withdrawn before any model call sends nothing.
    turn(watched)
    expect(await (await b.subscribe('watched', false)).json()).toEqual({ enabled: true, subscribed: false })
    turn(watched, { kind: 'completed' }, 'Nobody asked.')
    const untitled = await b.session('untitled')
    await b.subscribe('untitled', true)
    turn(untitled, { kind: 'completed' }, 'Untitled answer.')
    await expect.poll(() => b.smtp.messages.length).toBe(3)
    expect(b.smtp.messages[2]?.subject).toBe('Harness: Untitled conversation — answered')
    expect(b.smtp.messages.map(mail => mail.subject)).not.toContain('Harness: other — answered')
  })

  it('refuses malformed requests', async () => {
    const b = await start(enabled)
    expect((await b.api('session')).status).toBe(400)
    expect((await b.api('session?sessionId=')).status).toBe(400)
    for (const body of ['not json', '{}', '{"sessionId":"a","subscribed":"yes"}', '{"sessionId":"a","subscribed":true,"extra":1}']) {
      expect((await b.api('subscribe', { method: 'POST', headers: { 'content-type': 'application/json' }, body })).status, body).toBe(400)
    }
    expect((await b.api('status', { method: 'POST' })).status).not.toBe(200)
  })

  it('sends nothing while off, tests with the saved settings, and applies a switch-on at once', async () => {
    const b = await start(() => ({}))
    expect(await b.status()).toBeNull()
    expect(await b.test()).toMatchObject({ outcome: 'failed', kind: 'test', code: 'EMAIL_SETTINGS_INCOMPLETE' })
    expect(await b.state('watched')).toEqual({ enabled: false, subscribed: false })
    await b.subscribe('watched', true)
    const watched = await b.session('watched')
    turn(watched, { kind: 'completed' }, 'Too early.')

    writeVolatile(b.config.host, '127.0.0.1')
    writeVolatile(b.config.port, b.smtp.port)
    writeVolatile(b.config.security, 'none')
    writeVolatile(b.config.from, 'harness@example.test')
    writeVolatile(b.config.to, ['owner@example.test'])
    // A test needs the server, sender, and recipients, not the Enable switch.
    expect(await b.test()).toMatchObject({ outcome: 'sent', kind: 'test' })
    expect(b.smtp.messages.map(mail => mail.subject)).toEqual(['Harness: test email'])
    expect(b.smtp.messages[0]?.text).not.toContain('Open Harness')
    turn(watched, { kind: 'completed' }, 'Still off.')

    writeVolatile(b.config.enabled, true)
    expect(await b.state('watched')).toEqual({ enabled: true, subscribed: true })
    turn(watched, { kind: 'max-tokens' }, 'Now on.')
    await expect.poll(() => b.smtp.messages.length).toBe(2)
    expect(b.smtp.messages[1]?.text).toContain('Now on.\n\n[The answer reached the model\'s output limit and may be cut off.]')
  })

  it('logs and shows a failed delivery without affecting the turn', async () => {
    const b = await start(port => ({ ...enabled(port), username: 'harness', passwordEnv: 'WRONG_PASSWORD' }), { account: { user: 'harness', pass: 'smtp-secret' } })
    const warn = vi.spyOn(b.fiber.ctx.logger, 'warn')
    await b.subscribe('watched', true)
    const watched = await b.session('watched')
    turn(watched, { kind: 'completed' }, 'First.')
    await expect.poll(() => b.status()).toMatchObject({ outcome: 'failed', kind: 'turn', code: 'EMAIL_PASSWORD_UNAVAILABLE' })
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('could not email'), expect.stringContaining('watched'), 'the credential reference WRONG_PASSWORD holds no value')

    writeVolatile(b.config.passwordEnv, 'SMTP_PASSWORD')
    writeVolatile(b.config.to, ['owner@example.test', 'second@example.test'])
    turn(watched, { kind: 'completed' }, 'Second.')
    await expect.poll(() => b.smtp.messages.length).toBe(1)
    expect(b.smtp.messages[0]).toMatchObject({ user: 'harness', to: ['owner@example.test', 'second@example.test'] })
  })

  it('removes its routes and stops deliveries in flight on unload', async () => {
    const b = await start(enabled, { greetingDelay: 10_000 })
    await b.subscribe('watched', true)
    const watched = await b.session('watched')
    turn(watched, { kind: 'completed' }, 'Never delivered.')
    const testing = b.api('test', { method: 'POST' })
    await expect.poll(() => b.smtp.connections()).toBe(2)
    const started = Date.now()
    await b.fiber.dispose()
    expect(Date.now() - started).toBeLessThan(5000)
    // The test request in flight learns that the plugin stopped before the email was sent.
    expect((await testing).status).toBe(503)
    expect((await b.api('status')).status).toBe(404)
    turn(watched, { kind: 'completed' }, 'After unload.')
    expect(b.smtp.connections()).toBe(2)
    expect(b.smtp.messages).toEqual([])
  })

  it('declares its services', () => {
    expect(Email.name).toBe('email-notifications')
    expect(Email.inject).toEqual(['connection', 'credentials', 'storageDomain'])
  })
})
