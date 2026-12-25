/** What the browser half registers, when the menu action shows, what it does, and that it all leaves with the fiber. */
import { Context } from '@deepseek-ai/cordis'
import Schema from '@deepseek-ai/schemastery'
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { brandString } from '@deepseek-ai/dsh-brand'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { TestRemote } from '@deepseek-ai/dsh-client-test-runtime'
import { MenuRegistry } from '@deepseek-ai/dsh-client-ui-context-menu/src/client/registry.ts'
import type { ContextMenuTarget } from '@deepseek-ai/dsh-client-ui-context-menu/client'
import { SlotRegistry } from '@deepseek-ai/dsh-client-ui-renderer/client'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { resolveSlotLabel } from '@deepseek-ai/dsh-client-ui-slots/client'
import { apply as settingsApply, inject as settingsInject } from '@deepseek-ai/dsh-client-ui-settings/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { apply, inject } from '../src/client/index.ts'
import { EmailSettings } from '../src/client/EmailSettings.tsx'
import { en } from '../src/client/locales.ts'
import type { EmailSettingsInjected } from '../src/client/settings-form.ts'
import type { EmailSubscriptionState } from '../src/types.ts'

const SID = brandString<SessionId>('session-apply')

// The serialized volatile fields the Host publishes for the row; the Host's own schema module is not part of the browser program.
const SCHEMA = Schema.object({
  enabled: Schema.boolean().default(false),
  host: Schema.string(),
  port: Schema.natural().default(587),
  security: Schema.union(['starttls', 'tls', 'none']).default('starttls'),
  username: Schema.string(),
  passwordEnv: Schema.string().default('SMTP_PASSWORD'),
  from: Schema.string(),
  to: Schema.array(Schema.string()).default([]),
  linkBaseUrl: Schema.string(),
}).toJSON()

const VALUE = { enabled: false, port: 587, security: 'starttls', passwordEnv: 'SMTP_PASSWORD', to: [] }

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/**
 * A browser context with slots, locale, the menu registry, the real configuration forms, and a scripted Host.
 * @param served - namespaces the Host describes.
 * @param credentials - whether the Host serves the credentials Remote.
 */
async function bench(served: string[], credentials = true) {
  let host: EmailSubscriptionState = { enabled: true, subscribed: false }
  const fetcher = vi.fn(async (input: string | URL, init?: RequestInit): Promise<Response> => {
    const url = String(input)
    if (url.startsWith('api/email-notifications.session?')) return new Response(JSON.stringify(host))
    if (url === 'api/email-notifications.subscribe') {
      const body: unknown = JSON.parse(typeof init?.body === 'string' ? init.body : '')
      const subscribed = typeof body === 'object' && body !== null && 'subscribed' in body && body.subscribed === true
      host = { ...host, subscribed }
      return new Response(JSON.stringify(host))
    }
    if (url === 'api/email-notifications.status') return new Response(JSON.stringify({ latest: null }))
    return new Response('not found', { status: 404 })
  })
  vi.stubGlobal('fetch', fetcher)
  const ctx = new Context()
  onTestFinished(() => ctx.fiber.dispose())
  await ctx.plugin(SlotRegistry).await()
  const slots = ctx.get('slots') as SlotRegistry
  slots.register({
    name: 'root',
    children: {
      'settings.section': { kind: 'list', scope: 'root' },
      'contextMenu.icon': { kind: 'keyed', scope: 'root', inline: true },
    },
  } as never, () => null)
  ctx.provide('locale', new LocaleRuntime(ctx))
  ctx.locale.setLocale('en')
  const failed = vi.fn()
  const registry = new MenuRegistry(failed)
  onTestFinished(() => { registry.dispose() })
  const notify = vi.fn()
  ctx.provide('contextMenus', {
    active: createSnapshotStore<ContextMenuTarget | null>(null), open: vi.fn(), close: vi.fn(), notify,
    register: registry.register.bind(registry),
  } as never)
  const describeCredentials = vi.fn(() => Promise.resolve({ ok: true, value: { SMTP_PASSWORD: { configured: false, writable: true } } }))
  const describeSettings = vi.fn(() => Promise.resolve({
    ok: true,
    value: {
      writable: true, hasDocument: true,
      namespaces: served.map(ns => ({ ns, schema: SCHEMA, value: VALUE, base: VALUE, user: {}, applies: 'live', secrets: [], revision: 0 })),
    },
  }))
  const remote = new TestRemote(ctx, {
    ...credentials ? { credentials: { describe: describeCredentials, set: vi.fn() } } : {},
    settings: { describe: describeSettings },
  })
  await ctx.plugin({ inject: [...settingsInject], apply: settingsApply }).await()
  const fiber = ctx.plugin({ inject: [...inject], apply })
  await fiber.await()
  const setHost = (next: EmailSubscriptionState): void => { host = next }
  return { ctx, slots, registry, fiber, fetcher, failed, notify, remote, describeCredentials, describeSettings, setHost }
}

const TARGETS: ContextMenuTarget[] = [
  { kind: 'sessionHeader', value: { sessionId: SID } },
  { kind: 'session', value: { sessionId: SID, displayTitle: 'Plan' } },
]

function section(slots: SlotRegistry) {
  return slots.entries('settings.section').find(entry => entry.options.id === 'email-results')
}

async function labels(registry: MenuRegistry, target: ContextMenuTarget): Promise<(string | undefined)[][]> {
  const menu = registry.resolve(target)
  await menu.ready
  const rows = menu.source.getSnapshot().map(row => [row.label, row.icon?.key])
  menu.dispose()
  return rows
}

describe('email-notifications browser plugin', () => {
  it('declares the services it uses', () => {
    expect(inject).toEqual(['slots', 'locale', 'contextMenus', 'configForms', 'remote'])
  })

  it('toggles result emails from both conversation menus, and hides the action while emails are off', async () => {
    const b = await bench(['email-notifications'])
    for (const target of TARGETS) {
      expect(await labels(b.registry, target)).toEqual([[en['menu.subscribe'], 'email-notifications.email']])
    }
    const [url, init] = b.fetcher.mock.calls[0] ?? []
    expect(url).toBe(`api/email-notifications.session?sessionId=${SID}`)
    expect(init?.signal).toBeInstanceOf(AbortSignal)

    const menu = b.registry.resolve(TARGETS[0]!)
    await menu.ready
    menu.select('email-notifications.sessionHeader/email')
    await vi.waitFor(() => { expect(b.notify).toHaveBeenCalledWith(en['menu.subscribed'], true) })
    expect(b.fetcher).toHaveBeenCalledWith('api/email-notifications.subscribe', expect.objectContaining({
      method: 'POST', body: JSON.stringify({ sessionId: SID, subscribed: true }),
    }))
    expect(await labels(b.registry, TARGETS[1]!)).toEqual([[en['menu.unsubscribe'], 'email-notifications.email']])

    const off = b.registry.resolve(TARGETS[1]!)
    await off.ready
    off.select('email-notifications.session/email')
    await vi.waitFor(() => { expect(b.notify).toHaveBeenCalledWith(en['menu.unsubscribed'], true) })

    b.setHost({ enabled: false, subscribed: true })
    expect(await labels(b.registry, TARGETS[0]!)).toEqual([])
  })

  it('shows the failure when the Host refuses the change, and no action when the Host does not answer', async () => {
    const b = await bench(['email-notifications'])
    const menu = b.registry.resolve(TARGETS[0]!)
    await menu.ready
    b.fetcher.mockResolvedValueOnce(new Response('refused', { status: 500 }))
    menu.select('email-notifications.sessionHeader/email')
    await vi.waitFor(() => { expect(b.failed).toHaveBeenCalledWith(en['menu.failed']) })
    expect(b.notify).not.toHaveBeenCalled()

    b.fetcher.mockResolvedValueOnce(new Response('down', { status: 503 }))
    expect(await labels(b.registry, TARGETS[0]!)).toEqual([])
  })

  it('registers the Email results section while the Host serves the row, and removes everything on unload', async () => {
    const b = await bench(['email-notifications'])
    await vi.waitFor(() => { expect(section(b.slots)).toBeDefined() })
    const entry = section(b.slots)!
    expect(entry.component).toBe(EmailSettings)
    expect(entry.options).toMatchObject({ id: 'email-results', order: 40 })
    expect(resolveSlotLabel(entry.options.label)).toBe('Email results')
    const face: object | undefined = entry.inject?.()
    const form = face as EmailSettingsInjected
    await vi.waitFor(() => { expect(form.hooks.emailForm.getSnapshot().available).toBe(true) })
    expect(form.hooks.emailForm.getSnapshot().enabled.text).toBe('false')
    await vi.waitFor(() => { expect(b.describeCredentials).toHaveBeenCalledWith(['SMTP_PASSWORD']) })
    expect(form.hooks.emailForm.getSnapshot().passwordStored).toBe(false)

    // A password written on another surface changes no settings section; the forwarded event re-reads it.
    b.describeCredentials.mockResolvedValueOnce({ ok: true, value: { SMTP_PASSWORD: { configured: true, writable: true } } })
    b.remote.emit('credentials/reference-updated', ['SMTP_PASSWORD'])
    await vi.waitFor(() => { expect(form.hooks.emailForm.getSnapshot().passwordStored).toBe(true) })
    form.refreshDelivery()
    await vi.waitFor(() => { expect(form.hooks.emailDelivery.getSnapshot().view).toEqual({ status: 'ready', latest: null }) })

    expect(b.slots.entries('contextMenu.icon')).toHaveLength(1)
    await b.fiber.dispose()
    expect(section(b.slots)).toBeUndefined()
    expect(b.slots.entries('contextMenu.icon')).toHaveLength(0)
    expect(await labels(b.registry, TARGETS[0]!)).toEqual([])
    b.describeCredentials.mockClear()
    b.remote.emit('credentials/reference-updated', ['SMTP_PASSWORD'])
    expect(b.describeCredentials).not.toHaveBeenCalled()
  })

  it('registers no section while the Host does not serve the row or the credentials Remote, and keeps the menu action', async () => {
    for (const [served, credentials] of [[['other'], true], [['email-notifications'], false]] as const) {
      const b = await bench([...served], credentials)
      await vi.waitFor(() => { expect(b.describeSettings).toHaveBeenCalled() })
      await new Promise(resolve => setTimeout(resolve, 0))
      expect(section(b.slots)).toBeUndefined()
      expect(await labels(b.registry, TARGETS[0]!)).toEqual([[en['menu.subscribe'], 'email-notifications.email']])
    }
  })
})
