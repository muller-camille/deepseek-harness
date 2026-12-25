/** Result-email policy written through the profile's Settings service: refused before persistence, applied live, kept at restart. */
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it, onTestFinished } from 'vitest'
import { boot, initProfile, readProfilePatches, type ProfileContext } from '@deepseek-ai/dsh-app-boot'
import ConfigEditor from '@deepseek-ai/dsh-config-editor'
import * as Connection from '@deepseek-ai/dsh-client-connection'
import * as CredentialsLocal from '@deepseek-ai/dsh-credentials-local'
import WebServer from '@deepseek-ai/dsh-host-webserver'
import Settings from '@deepseek-ai/dsh-settings'
import Storage from '@deepseek-ai/dsh-storage'
import * as StorageDomain from '@deepseek-ai/dsh-storage-domain'
import * as StorageJson from '@deepseek-ai/dsh-storage-json'
import * as Email from '../src/index.ts'
import type { EmailSubscriptionState } from '../src/types.ts'
import { credentialDocument, temporaryDirectory } from './harness.ts'

it('refuses to switch emails on without a server, then applies and keeps a complete policy', async () => {
  const home = realpathSync(await temporaryDirectory('dsh-email-settings-'))
  const credentials = await credentialDocument(home, {})
  const dir = join(home, 'profiles', 'web')
  initProfile(dir, ['test-bundle'])
  const bundle = join(dir, 'node_modules', 'test-bundle')
  mkdirSync(bundle, { recursive: true })
  writeFileSync(join(home, 'package.json'), '{"name":"test-installation"}\n')
  writeFileSync(join(bundle, 'package.json'), JSON.stringify({ name: 'test-bundle', version: '1.0.0', dsh: { bundle: { patch: 'cordis.patch.yml' } } }))
  writeFileSync(join(bundle, 'cordis.patch.yml'), [
    '- insert:',
    '    - { id: config-editor, name: "cordis:editor" }',
    '    - { id: settings, name: "cordis:settings" }',
    '    - { id: webserver, name: "cordis:webserver", config: { host: 127.0.0.1, port: 0 } }',
    '    - { id: connection, name: "cordis:connection" }',
    `    - { id: credentials, name: "cordis:credentials", config: { path: ${JSON.stringify(credentials)}, watch: false } }`,
    '    - { id: storage, name: "cordis:storage" }',
    `    - { id: storage-json, name: "cordis:storage-json", config: { root: ${JSON.stringify(join(home, 'storage'))} } }`,
    '    - { id: storage-domain, name: "cordis:storage-domain", config: { backend: json } }',
    // The row exactly as the Web composition inserts it: no settings.
    '    - { id: email-notifications, name: "cordis:email" }',
    '',
  ].join('\n'))
  writeFileSync(join(dir, 'cordis.yml'), '[]\n')
  const profile: ProfileContext = {
    name: 'web', startedBundles: ['test-bundle'], dir, patchPath: join(dir, 'cordis.patch.yml'),
    installAnchor: join(home, 'package.json'), cwd: home, home, overlayPaths: [], telemetryDisabledEnv: undefined,
  }
  const start = async () => {
    const ctx = await boot('test', join(dir, 'cordis.yml'), readProfilePatches('web', profile), (root) => {
      root.provide('profileContext', profile)
      Object.assign(root.loader.builtins, {
        'editor': ConfigEditor, 'settings': Settings, 'webserver': WebServer, 'connection': Connection, 'credentials': CredentialsLocal,
        'storage': Storage, 'storage-json': StorageJson, 'storage-domain': StorageDomain, 'email': Email,
      })
    })
    onTestFinished(() => ctx.fiber.dispose())
    const connection = ctx.get('connection')!
    connection.authentication.register({ authenticate: () => connection.browserPeer })
    const origin = ctx.get('webServer')!.getOrigin()
    const state = async () => await (await fetch(`${origin}/api/email-notifications.session?sessionId=watched`)).json() as EmailSubscriptionState
    return { ctx, state }
  }
  const patch = () => existsSync(profile.patchPath) ? readFileSync(profile.patchPath, 'utf8') : ''

  const first = await start()
  const settings = first.ctx.get('settings')!
  const section = settings.describe().find(row => row.ns === 'email-notifications')
  expect(section?.value).toMatchObject({ enabled: false, port: 587, security: 'starttls', passwordEnv: 'SMTP_PASSWORD', to: [] })
  expect(await first.state()).toEqual({ enabled: false, subscribed: false, recipients: [] })
  const entry = first.ctx.configEditor.entries().find(row => row.options.id === 'email-notifications')!
  const fiber = entry.fiber

  const before = patch()
  await expect(settings.mutate('email-notifications', [{ op: 'set', path: ['enabled'], value: true }]))
    .rejects.toThrow('result emails cannot be enabled without host, from')
  expect(patch()).toBe(before)
  expect(await first.state()).toEqual({ enabled: false, subscribed: false, recipients: [] })

  // Default recipients are optional: each conversation can name its own.
  await settings.mutate('email-notifications', [
    { op: 'set', path: ['host'], value: '127.0.0.1' },
    { op: 'set', path: ['from'], value: 'harness@example.test' },
    { op: 'set', path: ['enabled'], value: true },
  ])
  expect(entry.fiber === fiber).toBe(true)
  expect(patch()).toContain('enabled: true')
  expect(await first.state()).toEqual({ enabled: true, subscribed: false, recipients: [] })
  await first.ctx.fiber.dispose()

  const second = await start()
  expect(await second.state()).toEqual({ enabled: true, subscribed: false, recipients: [] })
})
