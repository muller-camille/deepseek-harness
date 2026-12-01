import { describe, expect, it } from 'vitest'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { SHARE_LINKS_DOMAIN, ShareRegistry, parseShareId, shareView } from '../src/store.ts'
import type { ShareId } from '../src/types.ts'
import { storageContext, temporaryDirectory } from './harness.ts'

const SESSION = brandString<SessionId>('session-one')

async function registry(root: string, times: string[] = []) {
  const ctx = await storageContext(root)
  const domain = await ctx.storageDomain.open(SHARE_LINKS_DOMAIN)
  let tick = 0
  const now = () => new Date(times[tick++] ?? '2026-11-30T10:00:00.000Z')
  return { domain, links: new ShareRegistry(domain.table('links'), now) }
}

describe('ShareRegistry', () => {
  it('creates one link per target, lists newest first, and revokes durably', async () => {
    const root = await temporaryDirectory('dsh-share-store-')
    const { domain, links } = await registry(root, ['2026-11-30T10:00:00.000Z', '2026-11-30T11:00:00.000Z', '2026-11-30T12:00:00.000Z', '2026-11-30T09:00:00.000Z'])
    const conversation = await links.ensure({ target: 'session', sessionId: SESSION, label: 'Plan' })
    expect(conversation).toMatchObject({ target: 'session', sessionId: SESSION, label: 'Plan', createdAt: '2026-11-30T10:00:00.000Z' })
    expect(conversation.route).toBe(`share/${conversation.id}/`)
    expect(conversation).not.toHaveProperty('path')
    expect(parseShareId(conversation.id)).toBe(conversation.id)
    expect(await links.ensure({ target: 'session', sessionId: SESSION, label: 'Renamed' })).toEqual(conversation)
    const folder = await links.ensure({ target: 'folder', sessionId: SESSION, path: '/work/site', label: 'site' })
    const file = await links.ensure({ target: 'file', sessionId: SESSION, path: '/work/site', label: 'site' })
    expect(folder.path).toBe('/work/site')
    expect(file.id).not.toBe(folder.id)
    expect(await links.ensure({ target: 'folder', sessionId: brandString<SessionId>('other'), path: '/work/site', label: 'x' })).toEqual(folder)
    const other = await links.ensure({ target: 'session', sessionId: brandString<SessionId>('other'), label: '' })
    expect(other.id).not.toBe(conversation.id)
    expect(links.list().map(view => view.id)).toEqual([file.id, folder.id, conversation.id, other.id])
    expect(await links.revoke(folder.id)).toBe(true)
    expect(await links.revoke(folder.id)).toBe(false)
    expect(links.get(folder.id)).toBeUndefined()
    await domain.close()

    const reopened = await registry(root)
    expect(reopened.links.get(conversation.id)).toMatchObject({ target: 'session', label: 'Plan' })
    expect(reopened.links.get(folder.id)).toBeUndefined()
    await reopened.domain.close()
  })

  it('uses the default clock and accepts only well-formed ids', async () => {
    const ctx = await storageContext(await temporaryDirectory('dsh-share-clock-'))
    const domain = await ctx.storageDomain.open(SHARE_LINKS_DOMAIN)
    const view = await new ShareRegistry(domain.table('links')).ensure({ target: 'session', sessionId: SESSION, label: '' })
    expect(Number.isNaN(Date.parse(view.createdAt))).toBe(false)
    expect(view.id).toMatch(/^[A-Za-z0-9_-]{32}$/u)
    for (const value of ['', 'short', `${view.id}x`, `${view.id.slice(1)}.`, '../../../../../../../../etc/passwd']) {
      expect(parseShareId(value)).toBeUndefined()
    }
    expect(shareView(brandString<ShareId>('a'.repeat(32)), { target: 'file', sessionId: SESSION, path: '/f', label: 'f', createdAt: view.createdAt }))
      .toEqual({ id: 'a'.repeat(32), target: 'file', sessionId: SESSION, path: '/f', label: 'f', createdAt: view.createdAt, route: `share/${'a'.repeat(32)}/` })
    await domain.close()
  })
})
