/** The plugin over real services: routes, recipients, delivered files, turn emails, live settings changes, failures, and unload. */
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import { createLiveSession } from '@deepseek-ai/dsh-agent-loop-testkit'
import * as Connection from '@deepseek-ai/dsh-client-connection'
import CredentialsLocal from '@deepseek-ai/dsh-credentials-local'
import WebServer from '@deepseek-ai/dsh-host-webserver'
import { SessionId, type Session, type TurnEndReason } from '@deepseek-ai/dsh-session'
import * as Email from '../src/index.ts'
import type { EmailStatusResponse, EmailSubscriptionState, EmailTestResponse } from '../src/types.ts'
import {
  appendAssistant, appendPresented, credentialDocument, mountSessions, mountStorage, mountWorkspaceFiles, rootContext, temporaryDirectory,
  writeVolatile,
} from './harness.ts'
import { startSmtpServer, type SmtpServerOptions } from './smtp.ts'

const ERROR = { message: 'The model service is unavailable.', code: 'UNAVAILABLE' }

/**
 * Start the Web server, Connection, credentials, storage, Sessions, and workspace files, then the plugin.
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
  const workspace = join(root, 'workspace')
  await mkdir(workspace)
  await mountWorkspaceFiles(ctx, workspace)
  ctx.provide('sessionTitle', { get: (session: Session) => session.id === SessionId('watched') ? { title: 'Release plan' } : undefined } as never)
  const config = Email.Config(input(smtp.port))
  const fiber = ctx.plugin({ name: 'email-under-test', inject: Email.inject, apply: (scope: Context) => Email.apply(scope, config) })
  await fiber.await()
  const origin = ctx.webServer.getOrigin()
  const api = (path: string, init?: RequestInit) => fetch(`${origin}/api/email-notifications.${path}`, init)
  const subscribe = async (sessionId: string, subscribed: boolean, recipients?: readonly string[]) => api('subscribe', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ sessionId, subscribed, ...recipients === undefined ? {} : { recipients } }),
  })
  const state = async (sessionId: string) => await (await api(`session?sessionId=${sessionId}`)).json() as EmailSubscriptionState
  const status = async () => (await (await api('status')).json() as EmailStatusResponse).latest
  const test = async () => (await (await api('test', { method: 'POST' })).json() as EmailTestResponse).delivery
  const session = (id: string): Promise<Session> => createLiveSession(ctx, { id: SessionId(id) })
  return { ctx, config, fiber, smtp, workspace, api, subscribe, state, status, test, session }
}

function enabled(port: number) {
  return { enabled: true, host: '127.0.0.1', port, security: 'none', from: 'harness@example.test', to: ['owner@example.test'], linkBaseUrl: 'http://127.0.0.1:8080/' }
}

let turns = 0

/** Run one turn: start, optional answer, optional delivered files, end. */
function turn(session: Session, reason: TurnEndReason = { kind: 'completed' }, answer?: string, delivered: readonly string[] = []): void {
  turns += 1
  session.append('turn/start', { turn: turns })
  if (answer !== undefined) appendAssistant(session, turns, [answer])
  if (delivered.length > 0) appendPresented(session, turns, delivered)
  session.append('turn/end', { turn: turns, reason })
}

describe('email-notifications plugin', () => {
  it('emails each turn of a conversation switched on to its own recipients, with the files it delivered', async () => {
    const b = await start(port => ({ ...enabled(port), maxAttachmentBytes: 64 }))
    await writeFile(join(b.workspace, 'report.txt'), 'quarterly numbers')
    await writeFile(join(b.workspace, 'big.bin'), 'b'.repeat(100))
    // The dialog starts from the default recipients.
    expect(await b.state('watched')).toEqual({ enabled: true, subscribed: false, recipients: ['owner@example.test'] })
    const team = ['team@example.test', 'lead@example.test']
    expect(await (await b.subscribe('watched', true, team)).json()).toEqual({ enabled: true, subscribed: true, recipients: team })
    expect(await b.state('watched')).toEqual({ enabled: true, subscribed: true, recipients: team })
    const watched = await b.session('watched')
    const other = await b.session('other')

    turn(other, { kind: 'completed' }, 'Not watched.')
    turn(watched, { kind: 'completed' }, 'All set: the site builds.', [join(b.workspace, 'report.txt'), 'big.bin', 'missing.txt'])
    await expect.poll(() => b.smtp.messages.length).toBe(1)
    const [answered] = b.smtp.messages
    expect(answered).toMatchObject({ from: 'harness@example.test', to: team, subject: 'Harness: Release plan — answered' })
    expect(answered?.text).toContain([
      'All set: the site builds.', '', 'Delivered files:', '- report.txt (17 B), attached',
      '- big.bin (100 B), not attached: it does not fit in the 64 B attachment limit',
      '- missing.txt, not attached: the file no longer exists', '', '-- ', 'Conversation: Release plan', 'Ended: ',
    ].join('\n'))
    expect(answered?.text).toContain('Open Harness: http://127.0.0.1:8080/')
    expect(answered?.attachments.map(file => [file.filename, file.content.toString()])).toEqual([['report.txt', 'quarterly numbers']])
    await expect.poll(() => b.status()).toMatchObject({ outcome: 'sent', kind: 'turn' })

    turn(watched, { kind: 'aborted', reason: { kind: 'user' } }, 'Half an answer', ['report.txt'])
    // A failed turn still sends the files it delivered before the failure.
    turn(watched, { kind: 'error', error: ERROR }, undefined, ['report.txt'])
    await expect.poll(() => b.smtp.messages.length).toBe(2)
    expect(b.smtp.messages[1]).toMatchObject({ subject: 'Harness: Release plan — failed', to: team })
    expect(b.smtp.messages[1]?.text).toContain(`The turn failed: ${ERROR.message}\n\nDelivered files:\n- report.txt (17 B), attached`)
    expect(b.smtp.messages[1]?.attachments).toHaveLength(1)

    // A turn that opened before the plugin started cannot be read; a turn the model ended without text has no answer.
    watched.append('turn/end', { turn: 999, reason: { kind: 'completed' } })
    turns += 1
    watched.append('turn/start', { turn: turns })
    appendAssistant(watched, turns, [])
    watched.append('turn/end', { turn: turns, reason: { kind: 'completed' } })
    watched.append('turn/end', { turn: 998, reason: { kind: 'error', error: ERROR } })
    await expect.poll(() => b.smtp.messages.length).toBe(5)
    // Deliveries run side by side, so they can arrive in any order.
    expect(b.smtp.messages.slice(2).map(mail => mail.text.split('\n')[0]).sort()).toEqual([
      'Open Harness to read the answer.', 'The turn ended without a written answer.', `The turn failed: ${ERROR.message}`,
    ])

    // A new list replaces the conversation's recipients.
    expect(await (await b.subscribe('watched', true, ['solo@example.test'])).json()).toEqual({ enabled: true, subscribed: true, recipients: ['solo@example.test'] })
    // A turn whose input was withdrawn before any model call sends nothing.
    turn(watched)
    turn(watched, { kind: 'completed' }, 'For one.')
    await expect.poll(() => b.smtp.messages.length).toBe(6)
    expect(b.smtp.messages[5]).toMatchObject({ to: ['solo@example.test'], attachments: [] })
    expect(b.smtp.messages[5]?.text).not.toContain('Delivered files')
    expect(await (await b.subscribe('watched', false)).json()).toEqual({ enabled: true, subscribed: false, recipients: ['owner@example.test'] })
    turn(watched, { kind: 'completed' }, 'Nobody asked.')
    const untitled = await b.session('untitled')
    await b.subscribe('untitled', true, ['owner@example.test'])
    turn(untitled, { kind: 'completed' }, 'Untitled answer.')
    await expect.poll(() => b.smtp.messages.length).toBe(7)
    expect(b.smtp.messages[6]?.subject).toBe('Harness: Untitled conversation — answered')
    expect(b.smtp.messages.map(mail => mail.subject)).not.toContain('Harness: other — answered')
  })

  it('emails a conversation switched on without its own list to the default recipients current at each turn', async () => {
    const b = await start(enabled)
    const warn = vi.spyOn(b.fiber.ctx.logger, 'warn')
    // A switch-on without a list, as the released version's browser sends it.
    expect(await (await b.subscribe('watched', true)).json()).toEqual({ enabled: true, subscribed: true, recipients: ['owner@example.test'] })
    const watched = await b.session('watched')
    turn(watched, { kind: 'completed' }, 'First.')
    await expect.poll(() => b.smtp.messages.length).toBe(1)
    expect(b.smtp.messages[0]?.to).toEqual(['owner@example.test'])
    writeVolatile(b.config.to, ['desk@example.test'])
    turn(watched, { kind: 'completed' }, 'Second.')
    await expect.poll(() => b.smtp.messages.length).toBe(2)
    expect(b.smtp.messages[1]?.to).toEqual(['desk@example.test'])

    writeVolatile(b.config.to, [])
    expect(await b.state('watched')).toEqual({ enabled: true, subscribed: true, recipients: [] })
    turn(watched, { kind: 'completed' }, 'Third.')
    await expect.poll(() => b.status()).toMatchObject({ outcome: 'failed', kind: 'turn', code: 'EMAIL_NO_RECIPIENTS' })
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('could not email'), expect.stringContaining('watched'), 'there is no recipient to send it to')
    expect(await b.test()).toMatchObject({ outcome: 'failed', kind: 'test', code: 'EMAIL_NO_RECIPIENTS' })
    expect(b.smtp.messages).toHaveLength(2)
  })

  it('refuses malformed requests', async () => {
    const b = await start(enabled)
    expect((await b.api('session')).status).toBe(400)
    expect((await b.api('session?sessionId=')).status).toBe(400)
    for (const body of [
      'not json', '{}', '{"sessionId":"a","subscribed":"yes"}', '{"sessionId":"a","subscribed":true,"extra":1}',
      '{"sessionId":"a","subscribed":true,"recipients":[]}', '{"sessionId":"a","subscribed":true,"recipients":["nobody"]}',
      '{"sessionId":"a","subscribed":true,"recipients":"owner@example.test"}', '{"sessionId":"a","subscribed":false,"recipients":["owner@example.test"]}',
    ]) {
      expect((await b.api('subscribe', { method: 'POST', headers: { 'content-type': 'application/json' }, body })).status, body).toBe(400)
    }
    expect((await b.api('status', { method: 'POST' })).status).not.toBe(200)
  })

  it('sends nothing while off, tests with the saved settings, and applies a switch-on at once', async () => {
    const b = await start(() => ({}))
    expect(await b.status()).toBeNull()
    expect(await b.test()).toMatchObject({ outcome: 'failed', kind: 'test', code: 'EMAIL_SETTINGS_INCOMPLETE' })
    expect(await b.state('watched')).toEqual({ enabled: false, subscribed: false, recipients: [] })
    await b.subscribe('watched', true)
    const watched = await b.session('watched')
    turn(watched, { kind: 'completed' }, 'Too early.')

    writeVolatile(b.config.host, '127.0.0.1')
    writeVolatile(b.config.port, b.smtp.port)
    writeVolatile(b.config.security, 'none')
    writeVolatile(b.config.from, 'harness@example.test')
    writeVolatile(b.config.to, ['owner@example.test'])
    // A test needs the server, the sender, and default recipients, not the Enable switch.
    expect(await b.test()).toMatchObject({ outcome: 'sent', kind: 'test' })
    expect(b.smtp.messages.map(mail => mail.subject)).toEqual(['Harness: test email'])
    expect(b.smtp.messages[0]?.text).not.toContain('Open Harness')
    turn(watched, { kind: 'completed' }, 'Still off.')

    writeVolatile(b.config.enabled, true)
    expect(await b.state('watched')).toEqual({ enabled: true, subscribed: true, recipients: ['owner@example.test'] })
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
