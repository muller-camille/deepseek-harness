/** LDAP sign-in policy written through the profile's Settings service: refused before persistence, applied live, kept at restart. */
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it, onTestFinished } from 'vitest'
import { boot, initProfile, readProfilePatches, type ProfileContext } from '@deepseek-ai/dsh-app-boot'
import ConfigEditor from '@deepseek-ai/dsh-config-editor'
import * as Connection from '@deepseek-ai/dsh-client-connection'
import * as CredentialsLocal from '@deepseek-ai/dsh-credentials-local'
import WebServer from '@deepseek-ai/dsh-host-webserver'
import Settings from '@deepseek-ai/dsh-settings'
import * as Ldap from '../src/index.ts'
import { startFakeDirectory } from './fake-ldap.ts'
import { credentialDocument, temporaryDirectory } from './harness.ts'

const SERVICE = { dn: 'cn=dsh,dc=corp,dc=test', password: 'service-secret' }

it('refuses to switch sign-in on without the directory settings, then applies and keeps a complete policy', async () => {
  const home = realpathSync(await temporaryDirectory('dsh-ldap-settings-'))
  const directory = await startFakeDirectory({ service: SERVICE, entries: [{ dn: 'uid=alice,dc=corp,dc=test', uid: 'alice', password: 'alice-pass' }] })
  const credentials = await credentialDocument(home, { LDAP_BIND_PASSWORD: SERVICE.password })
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
    // The row exactly as the Web composition inserts it: no settings.
    '    - { id: authentication-ldap, name: "cordis:ldap" }',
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
        editor: ConfigEditor, settings: Settings, webserver: WebServer, connection: Connection, credentials: CredentialsLocal, ldap: Ldap,
      })
    })
    onTestFinished(() => ctx.fiber.dispose())
    const origin = ctx.get('webServer')!.getOrigin()
    return { ctx, root: () => fetch(`${origin}/`, { redirect: 'manual' }) }
  }
  const patch = () => existsSync(profile.patchPath) ? readFileSync(profile.patchPath, 'utf8') : ''

  const first = await start()
  const settings = first.ctx.get('settings')!
  const section = settings.describe().find(row => row.ns === 'authentication-ldap')
  expect(section?.value).toMatchObject({ enabled: false, bindPasswordEnv: 'LDAP_BIND_PASSWORD', allowedUsers: [] })
  expect((await first.root()).status).toBe(404)
  const entry = first.ctx.configEditor.entries().find(row => row.options.id === 'authentication-ldap')!
  const fiber = entry.fiber

  const before = patch()
  await expect(settings.mutate('authentication-ldap', [{ op: 'set', path: ['enabled'], value: true }]))
    .rejects.toThrow('LDAP sign-in cannot be enabled without url, bindDn, baseDn')
  expect(patch()).toBe(before)
  expect((await first.root()).status).toBe(404)

  await settings.mutate('authentication-ldap', [
    { op: 'set', path: ['url'], value: directory.url },
    { op: 'set', path: ['bindDn'], value: SERVICE.dn },
    { op: 'set', path: ['baseDn'], value: 'dc=corp,dc=test' },
    { op: 'set', path: ['allowedUsers'], value: ['alice'] },
    { op: 'set', path: ['enabled'], value: true },
  ])
  expect(entry.fiber === fiber).toBe(true)
  expect(patch()).toContain('enabled: true')
  expect((await first.root()).headers.get('location')).toBe('login')
  await first.ctx.fiber.dispose()

  const second = await start()
  expect((await second.root()).headers.get('location')).toBe('login')
})
