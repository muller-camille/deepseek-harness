import { describe, expect, it } from 'vitest'
import { brandString } from '@deepseek-ai/dsh-brand'
import * as Connection from '@deepseek-ai/dsh-client-connection'
import WebServer from '@deepseek-ai/dsh-host-webserver'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import * as ShareLinks from '../src/index.ts'
import type { ShareView } from '../src/types.ts'
import { storageContext, temporaryDirectory } from './harness.ts'

const SID = brandString<SessionId>('session-lifecycle')

describe('share-links plugin lifecycle', () => {
  it('reports missing services, removes its routes on unload, and keeps links across reloads', async () => {
    const root = await temporaryDirectory('dsh-share-lifecycle-')
    const ctx = await storageContext(root)
    await ctx.plugin(WebServer, { host: '127.0.0.1', port: 0 })
    await ctx.plugin(Connection).await()
    ctx.connection.authentication.register({ authenticate: () => ctx.connection.browserPeer })
    const origin = ctx.webServer.getOrigin()
    const post = (body: unknown) => fetch(`${origin}/api/share.create`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })

    let fiber = ctx.plugin(ShareLinks, {})
    await fiber.await()
    expect((await post({ target: 'session', sessionId: SID })).status).toBe(503)
    const workspace = ctx.plugin((scope) => { scope.provide('workspaceFiles', { scopeOf: async () => ({ sessionId: SID, workspaceRoot: root }) } as never) })
    await workspace.await()
    const link = await (await post({ target: 'session', sessionId: SID })).json() as ShareView
    expect(link.label).toBe('')
    const page = await fetch(`${origin}/share/${link.id}/`)
    expect(page.status).toBe(503)
    expect(await page.text()).toContain('This conversation cannot be read right now.')

    await fiber.dispose()
    const gone = await fetch(`${origin}/share/${link.id}/`)
    expect(gone.status).toBe(404)
    expect(await gone.text()).toBe('')
    expect((await fetch(`${origin}/api/share.list`)).status).not.toBe(200)

    fiber = ctx.plugin(ShareLinks, {})
    await fiber.await()
    const listed = await (await fetch(`${origin}/api/share.list`)).json() as { shares: ShareView[] }
    expect(listed.shares.map(share => share.id)).toEqual([link.id])
    const page2 = await fetch(`${origin}/share/${link.id}/`)
    expect(page2.status).toBe(503)
    expect(page2.headers.get('content-security-policy')).toContain('sandbox')
  })

  it('declares its services and validates policy', () => {
    expect(ShareLinks.name).toBe('share-links')
    expect(ShareLinks.inject).toEqual(['webServer', 'connection', 'storageDomain'])
    expect(ShareLinks.Config({})).toEqual({ liveRefreshMs: 3000, maxListingEntries: 1000, maxRenderedMarkdownBytes: 4194304 })
    expect(() => ShareLinks.Config({ liveRefreshMs: 100 })).toThrow()
  })
})
