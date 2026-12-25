/** The Web composition mounts result emails switched off, with no SMTP server to contact. */
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Context } from '@deepseek-ai/cordis'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import { loadOverlayPatches } from '@deepseek-ai/dsh-app-boot'
import * as Connection from '@deepseek-ai/dsh-client-connection'
import LocalCredentials from '@deepseek-ai/dsh-credentials-local'
import * as Email from '@deepseek-ai/dsh-host-email-notifications'
import WebServer from '@deepseek-ai/dsh-host-webserver'
import Storage from '@deepseek-ai/dsh-storage'
import * as StorageDomain from '@deepseek-ai/dsh-storage-domain'
import * as StorageJson from '@deepseek-ai/dsh-storage-json'
import { expect, it, onTestFinished } from 'vitest'

it('mounts result emails switched off in Web profiles', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-web-email-'))
  const ctx = new Context()
  onTestFinished(async () => {
    await ctx.fiber.dispose()
    await rm(root, { recursive: true, force: true })
  })
  ctx.baseUrl = 'file:///'
  await ctx.plugin(Loader).await()
  Object.assign(ctx.loader.builtins, {
    'webserver': WebServer, 'credentials': LocalCredentials, 'connection': Connection, 'storage': Storage,
    'storage-json': StorageJson, 'storage-domain': StorageDomain, 'email': Email,
  })
  const shipped = loadOverlayPatches('web-app', fileURLToPath(new URL('../cordis.patch.yml', import.meta.url)))
    .flatMap(patch => patch.insert ?? []).filter(row => row.id === 'email-notifications')
  expect(shipped).toEqual([{ id: 'email-notifications', name: '@deepseek-ai/dsh-host-email-notifications' }])
  await ctx.loader.root.update([
    { id: 'webserver', name: 'cordis:webserver', config: { host: '127.0.0.1', port: 0 } },
    { id: 'credentials', name: 'cordis:credentials', config: { path: join(root, 'credentials.yaml'), watch: false } },
    { id: 'connection', name: 'cordis:connection' },
    { id: 'storage', name: 'cordis:storage' },
    { id: 'storage-json', name: 'cordis:storage-json', config: { root: join(root, 'storage') } },
    { id: 'storage-domain', name: 'cordis:storage-domain', config: { backend: 'json' } },
    ...shipped.map(row => ({ ...row, name: 'cordis:email' })),
  ])
  await ctx.loader.await()

  const email = ctx.loader.resolve('email-notifications')
  expect(email.disabled).toBe(false)
  expect(email.fiber?.runtime?.Config).toBe(Email.Config)
  ctx.connection.authentication.register({ authenticate: () => ctx.connection.browserPeer })
  const api = (path: string, init?: RequestInit) => fetch(`${ctx.webServer.getOrigin()}/api/email-notifications.${path}`, init)
  expect(await (await api('session?sessionId=any')).json()).toEqual({ enabled: false, subscribed: false, recipients: [] })
  // With no server saved, a test is refused before any connection.
  expect(await (await api('test', { method: 'POST' })).json()).toMatchObject({ delivery: { outcome: 'failed', code: 'EMAIL_SETTINGS_INCOMPLETE' } })
})
