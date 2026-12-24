// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { syncedConfig } from '@deepseek-ai/dsh-client-test-runtime'
import ShortcutsService from '../src/client/index.ts'
import type { ShortcutCommandId } from '../src/protocol.ts'

const disposers: (() => Promise<void>)[] = []
afterEach(async () => {
  for (const dispose of disposers.splice(0)) await dispose()
  localStorage.clear()
  vi.restoreAllMocks()
})
function mount() {
  const ctx = new Context()
  ctx.provide('locale', new LocaleRuntime(ctx))
  const dispose = async () => { await ctx.fiber.dispose() }
  disposers.push(dispose)
  const service = new ShortcutsService(ctx, syncedConfig({ stopSequenceMs: 500 }))
  return { ctx, service, dispose }
}
const command = { id: 'test.toggle' as ShortcutCommandId, label: () => 'Toggle', aliases: [],
  defaults: {
    'web:macos': { code: 'KeyB', modifiers: ['primary', 'alt'] as const },
    'web:windows': { code: 'KeyB', modifiers: ['primary', 'alt'] as const },
  }, regions: ['page'] as const, modals: [],
  resolve: () => ({ status: 'handled' as const, run() {} }) }

it('describes registered binding conflicts on the visiting platform', async () => {
  vi.spyOn(navigator, 'platform', 'get').mockReturnValue('Win32')
  const { service } = mount()
  expect(service.platform).toBe('windows')
  const off = service.register(command)
  await vi.waitFor(() => { expect(service.config.getSnapshot().status).toBe('ready') })
  expect(service.describeBinding({ code: 'KeyB', modifiers: ['control', 'alt'] }).conflicts).toEqual([command.id])
  off()
  expect(service.describeBinding({ code: 'KeyB', modifiers: ['control', 'alt'] }).conflicts).toEqual([])
})

it('retains accepted bindings when localStorage rejects a write', async () => {
  const { service } = mount()
  await vi.waitFor(() => { expect(service.config.getSnapshot().status).toBe('ready') })
  vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => { throw new Error('quota exceeded') })
  const accepted = service.config.getSnapshot()
  expect((await service.edit({ type: 'reset-all' }, accepted.revision)).status).toBe('write-failed')
  expect(service.config.getSnapshot().document).toBe(accepted.document)
})

it('persists Web edits and presents normalized bindings through the public service', async () => {
  vi.spyOn(navigator, 'platform', 'get').mockReturnValue('Linux x86_64')
  const { service, ctx } = mount()
  await vi.waitFor(() => { expect(service.config.getSnapshot().status).toBe('ready') })
  expect(service.describeBinding(null)).toEqual({ binding: null, keys: [], issue: null, conflicts: [] })
  expect(service.describeBinding({ code: 'Slash', modifiers: ['primary'] }))
    .toMatchObject({ issue: null, binding: { code: 'Slash', modifiers: ['control'] } })
  const off = service.register({ ...command, defaults: {
    'web:macos': { code: 'Slash', modifiers: ['primary'] },
    'web:windows': { code: 'Slash', modifiers: ['primary'] },
    'web:linux': { code: 'Slash', modifiers: ['primary'] },
  } })
  await vi.waitFor(() => { expect(service.config.getSnapshot().status).toBe('ready') })
  const changed = vi.fn(); service.catalog.subscribe(changed)
  ctx.locale.addLanguage({ id: 'fr', label: 'Français', fallback: 'en' })
  ctx.locale.setLocale('fr'); expect(changed).toHaveBeenCalled()
  expect((await service.edit({ type: 'set', id: command.id, binding: null }, service.config.getSnapshot().revision)).status).toBe('saved')
  expect(service.catalog.getSnapshot()[0]?.keys).toEqual([])
  off()
})

it('reports fixed reservations as conflicts while their owner is mounted', () => {
  const { service } = mount()
  const off = service.registerFixed({ id: 'menu.close' as ShortcutCommandId, label: () => 'Close', keys: ['Esc'],
    bindings: [{ code: 'Escape', modifiers: [] }], group: 'menus' })
  expect(service.describeBinding({ code: 'Escape', modifiers: [] }).conflicts).toEqual(['menu.close'])
  expect(service.describeBinding({ code: 'Escape', modifiers: ['alt'] }).conflicts).toEqual([])
  off()
  expect(service.describeBinding({ code: 'Escape', modifiers: [] }).conflicts).toEqual([])
})
