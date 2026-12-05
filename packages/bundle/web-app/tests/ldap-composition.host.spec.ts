/** The Web composition mounts LDAP sign-in switched off beside the token link, and leaves it out of Desktop. */
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Context } from '@deepseek-ai/cordis'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import { loadOverlayPatches } from '@deepseek-ai/dsh-app-boot'
import * as Connection from '@deepseek-ai/dsh-client-connection'
import LocalCredentials from '@deepseek-ai/dsh-credentials-local'
import * as Token from '@deepseek-ai/dsh-host-authentication-token'
import * as Ldap from '@deepseek-ai/dsh-host-authentication-ldap'
import WebServer, { type WebEntryUrl } from '@deepseek-ai/dsh-host-webserver'
import { expect, it, onTestFinished } from 'vitest'

const SIGN_IN_ROWS: Readonly<Record<string, string>> = { 'authentication-token': 'cordis:token', 'authentication-ldap': 'cordis:ldap' }

it.each(['web', 'desktop'])('mounts LDAP sign-in switched off in Web profiles and not in Desktop: %s', async (profile) => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-web-ldap-'))
  const ctx = new Context()
  onTestFinished(async () => {
    await ctx.fiber.dispose()
    await rm(root, { recursive: true, force: true })
  })
  ctx.provide('profileContext', {
    name: profile, dir: root, patchPath: join(root, 'cordis.patch.yml'), installAnchor: join(root, 'package.json'),
    cwd: root, home: root, startedBundles: [], overlayPaths: [], telemetryDisabledEnv: undefined,
  })
  ctx.baseUrl = 'file:///'
  await ctx.plugin(Loader).await()
  Object.assign(ctx.loader.builtins, {
    webserver: WebServer, credentials: LocalCredentials, connection: Connection, token: Token, ldap: Ldap,
  })
  const shipped = loadOverlayPatches('web-app', fileURLToPath(new URL('../cordis.patch.yml', import.meta.url)))
    .flatMap(patch => patch.insert ?? []).filter(row => row.id in SIGN_IN_ROWS)
  expect(shipped.map(row => row.id)).toEqual(['authentication-token', 'authentication-ldap'])
  await ctx.loader.root.update([
    { id: 'webserver', name: 'cordis:webserver', config: { host: '127.0.0.1', port: 0 } },
    { id: 'credentials', name: 'cordis:credentials', config: { path: join(root, 'credentials.yaml'), watch: false } },
    { id: 'connection', name: 'cordis:connection' },
    ...shipped.map(row => ({ ...row, name: SIGN_IN_ROWS[row.id]! })),
  ])
  await ctx.loader.await()

  const ldap = ctx.loader.resolve('authentication-ldap')
  expect(ldap.disabled).toBe(profile === 'desktop')
  const origin = ctx.webServer.getOrigin()
  const entries: WebEntryUrl[] = []
  ctx.emit(ctx.webServer, 'webserver/entry-url', `${origin}/`, entries)
  // Only the token link is offered, and it still signs the browser in.
  expect(entries).toHaveLength(1)
  expect(entries[0]?.label).not.toContain('LDAP')
  const exchange = await fetch(entries[0]!.url, { redirect: 'manual' })
  expect(exchange.headers.get('location')).toBe('./')
  const cookie = String(exchange.headers.get('set-cookie')).split(';')[0]!
  expect('peer' in ctx.connection.admit({ headers: { host: new URL(origin).host, cookie } })).toBe(true)
  // Without a session nothing admits the request, and the root is not sent to a sign-in page.
  expect(ctx.connection.admit({ headers: { host: new URL(origin).host } })).toEqual({ rejection: 401 })
  expect((await fetch(`${origin}/`, { redirect: 'manual' })).headers.get('location')).toBeNull()

  const login = await fetch(`${origin}/login`, { redirect: 'manual' })
  if (profile === 'desktop') {
    expect(login.status).toBe(404)
    return
  }
  expect(ldap.fiber?.runtime?.Config).toBe(Ldap.Config)
  expect(login.status).toBe(303)
  expect(login.headers.get('location')).toBe('./')
})
