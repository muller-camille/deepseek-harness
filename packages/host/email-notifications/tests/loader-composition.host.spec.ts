/** The plugin's row booted from a cordis.yml through the real Loader, beside the services a Web profile provides. */
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { mkdir, writeFile } from 'node:fs/promises'
import { describe, expect, it, vi } from 'vitest'
import { FiberState } from '@deepseek-ai/cordis'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import Include from '@deepseek-ai/cordis-plugin-include'
import { createLiveSession, MemorySessionDataService } from '@deepseek-ai/dsh-agent-loop-testkit'
import * as WorkspaceFiles from '@deepseek-ai/dsh-api-workspace-files'
import * as Connection from '@deepseek-ai/dsh-client-connection'
import * as CredentialsLocal from '@deepseek-ai/dsh-credentials-local'
import * as LocalFileSystem from '@deepseek-ai/dsh-fs-local'
import WebServer from '@deepseek-ai/dsh-host-webserver'
import * as Email from '@deepseek-ai/dsh-host-email-notifications'
import { SessionId, type Session } from '@deepseek-ai/dsh-session'
import Projections from '@deepseek-ai/dsh-session-projection'
import SessionStore from '@deepseek-ai/dsh-session-store'
import Storage from '@deepseek-ai/dsh-storage'
import * as StorageDomain from '@deepseek-ai/dsh-storage-domain'
import * as StorageJson from '@deepseek-ai/dsh-storage-json'
import * as TypertRegistry from '@deepseek-ai/dsh-typert-registry'
import type { EmailSubscriptionState, EmailTestResponse } from '../src/types.ts'
import { appendAssistant, appendPresented, credentialDocument, rootContext, temporaryDirectory } from './harness.ts'
import { startSmtpServer } from './smtp.ts'

/**
 * Boot the plugin's row from a cordis.yml through the Loader.
 * @param rowConfig - the row's `config` lines, given the SMTP server's port; by default the policy switches emails on.
 */
async function boot(rowConfig: (port: number) => string[] = port => [
  '  config:',
  '    enabled: true',
  '    host: 127.0.0.1',
  `    port: ${String(port)}`,
  '    security: none',
  '    from: harness@example.test',
  '    to: [owner@example.test]',
]) {
  const root = await temporaryDirectory('dsh-email-loader-')
  const smtp = await startSmtpServer()
  const credentials = await credentialDocument(root, {})
  const workspace = join(root, 'workspace')
  await mkdir(workspace)
  const configPath = join(root, 'cordis.yml')
  await writeFile(configPath, [
    "- name: '@deepseek-ai/dsh-host-webserver'",
    '  config: { host: 127.0.0.1, port: 0 }',
    "- name: '@deepseek-ai/dsh-client-connection'",
    "- name: '@deepseek-ai/dsh-credentials-local'",
    `  config: { path: ${JSON.stringify(credentials)}, watch: false }`,
    "- name: '@deepseek-ai/dsh-storage'",
    "- name: '@deepseek-ai/dsh-storage-json'",
    `  config: { root: ${JSON.stringify(join(root, 'storage'))} }`,
    "- name: '@deepseek-ai/dsh-storage-domain'",
    '  config: { backend: json }',
    "- name: '@deepseek-ai/dsh-session-store'",
    "- name: 'session-data-memory'",
    "- name: '@deepseek-ai/dsh-session-projection'",
    "- name: '@deepseek-ai/dsh-fs-local'",
    `  config: { cwd: ${JSON.stringify(workspace)} }`,
    "- name: '@deepseek-ai/dsh-typert-registry'",
    "- name: '@deepseek-ai/dsh-api-workspace-files'",
    '- id: email-notifications',
    "  name: '@deepseek-ai/dsh-host-email-notifications'",
    ...rowConfig(smtp.port),
    '',
  ].join('\n'))
  const context = rootContext()
  context.baseUrl = pathToFileURL(root).href + '/'
  // The sandbox policy names every Session's workspace; a Web profile derives it from the Session's directory.
  context.provide('sandboxPolicy', { workspaceRoot: workspace, resolve: () => ({ mode: 'workspace-write', workspaceRoot: workspace }) } as never)
  await context.plugin(Loader)
  context.loader.builtins.include = Include
  const modules = new Map<string, unknown>([
    ['@deepseek-ai/dsh-host-webserver', WebServer],
    ['@deepseek-ai/dsh-client-connection', Connection],
    ['@deepseek-ai/dsh-credentials-local', CredentialsLocal],
    ['@deepseek-ai/dsh-storage', Storage],
    ['@deepseek-ai/dsh-storage-json', StorageJson],
    ['@deepseek-ai/dsh-storage-domain', StorageDomain],
    ['@deepseek-ai/dsh-session-store', SessionStore],
    ['session-data-memory', MemorySessionDataService],
    ['@deepseek-ai/dsh-session-projection', Projections],
    ['@deepseek-ai/dsh-fs-local', LocalFileSystem],
    ['@deepseek-ai/dsh-typert-registry', TypertRegistry],
    ['@deepseek-ai/dsh-api-workspace-files', WorkspaceFiles],
    ['@deepseek-ai/dsh-host-email-notifications', Email],
  ])
  context.loader.internal = {
    version: 'v2',
    async import(specifier: string) {
      if (!modules.has(specifier)) throw new Error(`unexpected Loader import: ${specifier}`)
      return modules.get(specifier)
    },
  } as never
  await context.loader.create({ name: 'cordis:include', config: { path: pathToFileURL(configPath).href } })
  await context.loader.await()
  const connection = context.get('connection')!
  connection.authentication.register({ authenticate: () => connection.browserPeer })
  const origin = context.get('webServer')!.getOrigin()
  const api = (path: string, init?: RequestInit) => fetch(`${origin}/api/email-notifications.${path}`, init)
  const entry = [...context.loader.entries()].find(candidate => candidate.options.id === 'email-notifications')
  if (entry === undefined) throw new Error('the email-notifications row is missing')
  /** Replace the row's config through the Loader, as a Settings write does. */
  const configure = async (config: Record<string, unknown>) => {
    await context.loader.update(entry.id, { config })
    await context.loader.await()
  }
  const state = async (sessionId: string) => await (await api(`session?sessionId=${sessionId}`)).json() as EmailSubscriptionState
  const subscribe = (sessionId: string, recipients?: readonly string[]) => api('subscribe', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ sessionId, subscribed: true, ...recipients === undefined ? {} : { recipients } }),
  })
  const session = (id: string): Promise<Session> => createLiveSession(context, { id: SessionId(id) })
  return { context, smtp, workspace, api, entry, configure, state, subscribe, session }
}

function answer(session: Session, turn: number, text: string, delivered: readonly string[] = []): void {
  session.append('turn/start', { turn })
  appendAssistant(session, turn, [text])
  if (delivered.length > 0) appendPresented(session, turn, delivered)
  session.append('turn/end', { turn, reason: { kind: 'completed' } })
}

describe('email-notifications real Loader composition', () => {
  it('emails the turn results of a conversation switched on to its recipients with its files, and switches off live', async () => {
    const b = await boot()
    const fiber = b.entry.fiber
    expect(fiber?.runtime?.Config).toBe(Email.Config)
    expect(await (await b.subscribe('watched', ['team@example.test'])).json()).toEqual({ enabled: true, subscribed: true, recipients: ['team@example.test'] })
    const watched = await b.session('watched')
    await writeFile(join(b.workspace, 'chart.svg'), '<svg/>')
    answer(watched, 1, 'All set.', [join(b.workspace, 'chart.svg')])
    await expect.poll(() => b.smtp.messages.length).toBe(1)
    expect(b.smtp.messages[0]).toMatchObject({ to: ['team@example.test'], subject: 'Harness: Untitled conversation — answered' })
    expect(b.smtp.messages[0]?.text.startsWith('All set.\n\nDelivered files:\n- chart.svg (6 B), attached\n\n-- \n')).toBe(true)
    expect(b.smtp.messages[0]?.attachments.map(file => [file.filename, file.content.toString()])).toEqual([['chart.svg', '<svg/>']])

    await b.configure({ host: '127.0.0.1', port: b.smtp.port, security: 'none', from: 'harness@example.test', to: ['owner@example.test'] })
    expect(b.entry.fiber).toBe(fiber)
    expect(await b.state('watched')).toEqual({ enabled: false, subscribed: true, recipients: ['team@example.test'] })
    answer(watched, 2, 'Off now.')
    const test = await (await b.api('test', { method: 'POST' })).json() as EmailTestResponse
    expect(test.delivery).toMatchObject({ outcome: 'sent', kind: 'test' })
    expect(b.smtp.messages.map(mail => mail.subject)).toEqual(['Harness: Untitled conversation — answered', 'Harness: test email'])
  })

  it('loads a row without settings switched off and keeps it off when switching on lacks a server', async () => {
    const b = await boot(() => [])
    expect(await b.state('watched')).toEqual({ enabled: false, subscribed: false, recipients: [] })
    const test = await (await b.api('test', { method: 'POST' })).json() as EmailTestResponse
    expect(test.delivery).toMatchObject({ outcome: 'failed', code: 'EMAIL_SETTINGS_INCOMPLETE' })

    // The Host refuses this combination; the running references keep their values and the fiber is not remounted.
    const fiber = b.entry.fiber
    const warn = vi.spyOn(b.context.logger, 'warn')
    await b.configure({ enabled: true })
    const refusal = warn.mock.calls.flat().find(argument => argument instanceof Error)
    expect(refusal?.message).toContain('result emails cannot be enabled without host, from')
    expect(b.entry.fiber).toBe(fiber)
    expect(await b.state('watched')).toEqual({ enabled: false, subscribed: false, recipients: [] })
  })

  it('refuses to load a row that switches emails on without a server', async () => {
    const b = await boot(() => ['  config: { enabled: true, from: harness@example.test }'])
    expect((await b.api('status')).status).toBe(404)
    expect(b.entry.fiber?.state).toBe(FiberState.FAILED)
  })
})
