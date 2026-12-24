/** locale apply wiring: service and common dictionary provision, native
 * initialization, and Host preference adoption. */
import { Context } from '@deepseek-ai/cordis'
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { SlotRegistry } from '@deepseek-ai/dsh-client-ui-renderer/client'
import { apply as settingsApply, inject as settingsInject } from '@deepseek-ai/dsh-client-ui-settings/client'
import { TestRemote } from '@deepseek-ai/dsh-client-test-runtime'
import { apply, inject } from '@deepseek-ai/dsh-client-locale/client'
import type { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { LOCALE_SETTINGS_NAMESPACE, LocaleSettingsSchema } from '../src/locale-settings.ts'

const SLOT = 'settings.general.item'
afterEach(() => { vi.unstubAllGlobals() })

async function bench(preference?: string) {
  const ctx = new Context()
  await ctx.plugin(SlotRegistry).await()
  let revision = 0
  const namespace = () => ({
    ns: LOCALE_SETTINGS_NAMESPACE,
    schema: LocaleSettingsSchema.toJSON(),
    value: preference === undefined ? {} : { preference },
    autoGenerate: true, applies: 'live' as const,
    secrets: [],
    revision,
  })
  const describe = vi.fn(async () => ({
    ok: true as const,
    value: { writable: true, hasDocument: true, namespaces: [namespace()] },
  }))
  const mutate = vi.fn(async (_ns: string, ops: { value: string }[]) => {
    preference = ops[0]!.value
    revision += 1
    return { ok: true as const, value: namespace() }
  })
  const events = new TestRemote(ctx, { settings: { describe, mutate } })
  await ctx.plugin({ inject: [...settingsInject], apply: settingsApply }).await()
  return {
    ctx, slots: ctx.get('slots') as SlotRegistry, describe, mutate, events,
    setHostPreference: (next: string | undefined) => { preference = next; revision += 1 },
  }
}

/** Stand in for the settings shell: declare the General item slot from root. */
function declareItems(slots: SlotRegistry): () => void {
  return slots.register(
    { name: 'root', children: { [SLOT]: { kind: 'list', scope: 'root' } } } as never,
    () => null,
  )
}

/** Add a test language pack, the way a third-party plugin contributes one. */
async function addItalian(ctx: Context): Promise<void> {
  await ctx.plugin({
    inject: ['locale'],
    apply: packCtx => packCtx.effect(
      () => packCtx.locale.addLanguage({ id: 'it', label: 'Italiano', fallback: 'en' }),
      'test language pack registration',
    ),
  }).await()
}

describe('locale apply', () => {
  it.each(['resolve', 'reject'] as const)('contains a late native initialization %s after unloading', async (outcome) => {
    const b = await bench()
    const ready = Promise.withResolvers<unknown>()
    const read = vi.fn(() => ready.promise)
    const onChange = vi.fn()
    vi.stubGlobal('__DSH_LOCALE__', { read, onChange })
    const fiber = b.ctx.plugin({ inject: [...inject], apply })
    try {
      await vi.waitFor(() => { expect(read).toHaveBeenCalledOnce() })
      const disposal = fiber.dispose()
      if (outcome === 'resolve') ready.resolve({ languages: ['en-US'], preference: null })
      else ready.reject(new Error('native window closed'))
      await disposal
      expect(b.ctx.get('locale')).toBeUndefined()
      expect(onChange).not.toHaveBeenCalled()
    } finally {
      ready.resolve({ languages: ['en-US'], preference: null })
      await b.ctx.fiber.dispose()
    }
  })

  it('awaits native initialization and reports later changes only while mounted', async () => {
    const b = await bench()
    const ready = Promise.withResolvers<unknown>()
    const onChange = vi.fn()
    vi.stubGlobal('__DSH_LOCALE__', { read: () => ready.promise, onChange })
    const fiber = b.ctx.plugin({ inject: [...inject], apply })
    try {
      expect(b.ctx.get('locale')).toBeUndefined()
      ready.resolve({ languages: ['en-US'], preference: null })
      await fiber.await()
      const locale = b.ctx.get('locale') as LocaleRuntime
      expect(locale.getSnapshot().active).toBe('en')
      expect(onChange).toHaveBeenLastCalledWith('en')
      await addItalian(b.ctx)
      locale.setLocale('it')
      expect(onChange).toHaveBeenLastCalledWith('it')
      await fiber.dispose()
      const calls = onChange.mock.calls.length
      b.ctx.emit('locale/change', { active: 'en', locales: [], revision: 99 })
      expect(onChange).toHaveBeenCalledTimes(calls)
    } finally {
      ready.resolve({ languages: ['en-US'], preference: null })
      await b.ctx.fiber.dispose()
    }
  })

  it('declares the slot service', () => {
    expect(inject).toEqual(['slots', 'remote', 'configForms'])
  })

  it('provides the service with English as its only language and registers no settings row', async () => {
    const b = await bench()
    onTestFinished(() => b.ctx.fiber.dispose())
    declareItems(b.slots)
    await b.ctx.plugin({ inject: [...inject], apply }).await()
    const locale = b.ctx.get('locale') as LocaleRuntime
    // The common dictionary is registered: the (ns, locale) seat is occupied.
    expect(() => locale.register('common', 'en', {})).toThrow('already has locale')
    expect(locale.bind('common')('cancel')).toBe('Cancel')
    expect(locale.getSnapshot().locales).toEqual([{ id: 'en', label: 'English' }])
    expect(b.slots.entries(SLOT)).toHaveLength(0)
  })

  it('opens in English when the Host stores a language this build does not ship', async () => {
    const b = await bench('zh')
    onTestFinished(() => b.ctx.fiber.dispose())
    await b.ctx.plugin({ inject: [...inject], apply }).await()
    const locale = b.ctx.get('locale') as LocaleRuntime
    expect(locale.getSnapshot().active).toBe('en')
    expect(locale.bind('common')('cancel')).toBe('Cancel')
    expect(b.mutate).not.toHaveBeenCalled()
  })

  it('loads and refreshes the explicit Host preference after nonblocking activation', async () => {
    const b = await bench()
    onTestFinished(() => b.ctx.fiber.dispose())
    await b.ctx.plugin({ inject: [...inject], apply }).await()
    await addItalian(b.ctx)
    const locale = b.ctx.get('locale') as LocaleRuntime
    // The shared mirror read once at bench time; a Host-side change reaches it
    // through the document invalidation, exactly as production announces one.
    b.setHostPreference('it')
    b.events.emit('settings/document-updated', [LOCALE_SETTINGS_NAMESPACE, 0])
    await vi.waitFor(() => { expect(locale.getLocale().active).toBe('it') })
    // Cleared preference falls back to the provisional locale.
    b.setHostPreference(undefined)
    b.events.emit('settings/document-updated', [LOCALE_SETTINGS_NAMESPACE, 0])
    await vi.waitFor(() => { expect(locale.getLocale().active).toBe('en') })
    b.setHostPreference('it')
    b.events.emit('settings/document-updated', [LOCALE_SETTINGS_NAMESPACE, 0])
    await vi.waitFor(() => { expect(locale.getLocale().active).toBe('it') })
    expect(b.describe).toHaveBeenCalledTimes(4)
  })
})
