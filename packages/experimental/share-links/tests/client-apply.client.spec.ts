import { Context } from '@deepseek-ai/cordis'
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { brandString } from '@deepseek-ai/dsh-brand'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { MenuRegistry } from '@deepseek-ai/dsh-client-ui-context-menu/src/client/registry.ts'
import type { ContextMenuTarget } from '@deepseek-ai/dsh-client-ui-context-menu/client'
import { SlotRegistry } from '@deepseek-ai/dsh-client-ui-renderer/client'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { apply, inject } from '../src/client/index.ts'
import { ShareDialog, type ShareDialogInjected } from '../src/client/ShareDialog.tsx'
import type { ShareId, ShareView } from '../src/types.ts'

const SID = brandString<SessionId>('session-apply')
const link: ShareView = { id: brandString<ShareId>('l'.repeat(32)), target: 'file', sessionId: SID, path: '/work/a.md', label: 'a.md', createdAt: '2026-11-30T10:00:00.000Z', route: `share/${'l'.repeat(32)}/` }

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** The fake Host's answer to each share route the plugin calls. */
function replyTo(input: string | URL): object {
  const url = String(input)
  if (url === 'api/share.list') return { shares: [link] }
  if (url === 'api/share.revoke') return { revoked: true }
  return link
}

async function bench() {
  const fetcher = vi.fn(async (input: string | URL, _init?: RequestInit) => new Response(JSON.stringify(replyTo(input))))
  vi.stubGlobal('fetch', fetcher)
  vi.stubGlobal('document', { baseURI: 'http://127.0.0.1:3080/' })
  const clipboard = vi.fn(async () => undefined)
  vi.stubGlobal('navigator', { clipboard: { writeText: clipboard } })
  const ctx = new Context()
  onTestFinished(() => ctx.fiber.dispose())
  await ctx.plugin(SlotRegistry).await()
  const slots = ctx.get('slots') as SlotRegistry
  slots.register({
    name: 'root',
    children: {
      'shell.overlay': { kind: 'list', scope: 'root' },
      'contextMenu.icon': { kind: 'keyed', scope: 'root', inline: true },
    },
  } as never, () => null)
  ctx.provide('locale', new LocaleRuntime(ctx))
  ctx.locale.setLocale('en')
  const registry = new MenuRegistry(vi.fn())
  onTestFinished(() => { registry.dispose() })
  const active = createSnapshotStore<ContextMenuTarget | null>(null)
  ctx.provide('contextMenus', { active, open: vi.fn(), close: vi.fn(), register: registry.register.bind(registry) } as never)
  const fiber = ctx.plugin({ inject: [...inject], apply })
  await fiber.await()
  const overlay = () => slots.entries('shell.overlay').find(entry => entry.options.id === 'share-links.dialog')
  const injected = (): ShareDialogInjected => {
    const entry = overlay()
    if (entry?.inject === undefined) throw new Error('the dialog overlay has no injection')
    const face: object = entry.inject()
    return face as ShareDialogInjected
  }
  return { ctx, slots, registry, fiber, fetcher, clipboard, overlay, injected }
}

describe('share-links browser plugin', () => {
  it('adds the share action to conversation, file, and folder menus', async () => {
    const b = await bench()
    expect(inject).toEqual(['slots', 'locale', 'contextMenus'])
    const targets: ContextMenuTarget[] = [
      { kind: 'sessionHeader', value: { sessionId: SID } },
      { kind: 'session', value: { sessionId: SID, displayTitle: 'Plan' } },
      { kind: 'file', value: { sessionId: SID, path: 'a.md' } },
      { kind: 'directory', value: { sessionId: SID, path: '/work/site' } },
    ]
    for (const [index, target] of targets.entries()) {
      const menu = b.registry.resolve(target)
      expect(menu.source.getSnapshot().map(row => [row.label, row.icon?.key])).toEqual([['Share read-only link', 'share-links.share']])
      menu.select(`share-links.${target.kind}/share`)
      await vi.waitFor(() => { expect(b.fetcher).toHaveBeenCalledTimes(index + 1) })
    }
    expect(b.fetcher.mock.calls.map(call => call[0])).toEqual(['api/share.create', 'api/share.create', 'api/share.create', 'api/share.create'])
    expect(b.fetcher.mock.calls.map((call): unknown => JSON.parse(typeof call[1]?.body === 'string' ? call[1].body : ''))).toEqual([
      { target: 'session', sessionId: SID },
      { target: 'session', sessionId: SID },
      { target: 'path', sessionId: SID, path: 'a.md' },
      { target: 'path', sessionId: SID, path: '/work/site' },
    ])
    b.ctx.locale.setLocale('zh')
    expect(b.registry.resolve(targets[0]!).source.getSnapshot()[0]?.label).toBe('分享只读链接')
    expect(b.slots.entries('contextMenu.icon')).toHaveLength(1)
    await b.fiber.dispose()
    expect(b.registry.resolve(targets[2]!).source.getSnapshot()).toEqual([])
    expect(b.slots.entries('contextMenu.icon')).toHaveLength(0)
    expect(b.overlay()).toBeUndefined()
  })

  it('binds the dialog overlay to one controller', async () => {
    const b = await bench()
    expect(b.overlay()?.component).toBe(ShareDialog)
    const face = b.injected()
    face.showList()
    await vi.waitFor(() => { expect(face.hooks.shareDialog.getSnapshot().view).toEqual({ kind: 'list', list: { status: 'ready', shares: [link] } }) })
    expect(face.linkOf(link)).toBe(`http://127.0.0.1:3080/share/${'l'.repeat(32)}/`)
    face.copy(link)
    await vi.waitFor(() => { expect(face.hooks.shareDialog.getSnapshot().copied).toBe(link.id) })
    face.stop(link)
    await vi.waitFor(() => { expect(face.hooks.shareDialog.getSnapshot().view).toEqual({ kind: 'list', list: { status: 'ready', shares: [] } }) })
    face.close()
    expect(face.hooks.shareDialog.getSnapshot().view).toBeNull()
  })
})
