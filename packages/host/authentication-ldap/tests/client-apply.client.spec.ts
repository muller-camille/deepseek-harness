/** What the browser half registers, when, which credential it watches, and that it all leaves with the fiber. */
import { Context } from '@deepseek-ai/cordis'
import Schema from '@deepseek-ai/schemastery'
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { TestRemote } from '@deepseek-ai/dsh-client-test-runtime'
import { SlotRegistry } from '@deepseek-ai/dsh-client-ui-renderer/client'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { resolveSlotLabel } from '@deepseek-ai/dsh-client-ui-slots/client'
import { apply as settingsApply, inject as settingsInject } from '@deepseek-ai/dsh-client-ui-settings/client'
import { apply, inject } from '../src/client/index.ts'
import { LdapSettings } from '../src/client/LdapSettings.tsx'
import { SignOut, type SignOutInjected } from '../src/client/SignOut.tsx'
import type { LdapSettingsInjected } from '../src/client/settings-form.ts'

// The serialized volatile fields the Host publishes for the row; the Host's own schema module is not part of the browser program.
const SCHEMA = Schema.object({
  enabled: Schema.boolean().default(false),
  url: Schema.string(),
  startTls: Schema.boolean().default(false),
  bindDn: Schema.string(),
  bindPasswordEnv: Schema.string().default('LDAP_BIND_PASSWORD'),
  baseDn: Schema.string(),
  userFilter: Schema.string().default('(uid={username})'),
  allowedUsers: Schema.array(Schema.string()).default([]),
  timeoutMs: Schema.natural().default(10_000),
}).toJSON()

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const VALUE = {
  enabled: false, startTls: false, bindPasswordEnv: 'LDAP_BIND_PASSWORD', userFilter: '(uid={username})', allowedUsers: [], timeoutMs: 10000,
}

/**
 * A browser context with slots, locale, the real configuration forms, and a scripted Remote.
 * @param served - namespaces the Host describes.
 * @param credentials - whether the Host serves the credentials Remote.
 */
async function bench(served: string[], credentials = true) {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ username: 'alice' }))))
  const ctx = new Context()
  onTestFinished(() => ctx.fiber.dispose())
  await ctx.plugin(SlotRegistry).await()
  const slots = ctx.get('slots') as SlotRegistry
  slots.register({
    name: 'root',
    children: {
      'sidebar.footer.action': { kind: 'list', scope: 'root' },
      'settings.section': { kind: 'list', scope: 'root' },
    },
  } as never, () => null)
  const locale = new LocaleRuntime(ctx)
  locale.setLocale('zh')
  ctx.provide('locale', locale)
  const describeCredentials = vi.fn(() => Promise.resolve({
    ok: true, value: { LDAP_BIND_PASSWORD: { configured: false, writable: true } },
  }))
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
  return { ctx, slots, remote, describeCredentials, describeSettings }
}

function section(slots: SlotRegistry) {
  return slots.entries('settings.section').find(entry => entry.options.id === 'ldap-sign-in')
}

describe('authentication-ldap browser plugin', () => {
  it('declares the services it uses', () => {
    expect(inject).toEqual(['slots', 'locale', 'configForms', 'remote'])
  })

  it('registers the sign-out action and the LDAP sign-in section, and removes them on unload', async () => {
    const b = await bench(['authentication-ldap'])
    const fiber = b.ctx.plugin({ inject: [...inject], apply })
    await fiber.await()
    const footer = b.slots.entries('sidebar.footer.action')[0]
    expect(footer?.component).toBe(SignOut)
    const footerFace: object | undefined = footer?.inject?.()
    const face = footerFace as SignOutInjected
    await vi.waitFor(() => { expect(face.hooks.ldapUser.getSnapshot()).toBe('alice') })

    await vi.waitFor(() => { expect(section(b.slots)).toBeDefined() })
    const entry = section(b.slots)!
    expect(entry.component).toBe(LdapSettings)
    expect(entry.options).toMatchObject({ id: 'ldap-sign-in', order: 30 })
    expect(resolveSlotLabel(entry.options.label)).toBe('LDAP 登录')
    const sectionFace: object | undefined = entry.inject?.()
    const form = sectionFace as LdapSettingsInjected
    await vi.waitFor(() => { expect(form.hooks.ldapForm.getSnapshot().available).toBe(true) })
    expect(form.hooks.ldapForm.getSnapshot().enabled.text).toBe('false')
    await vi.waitFor(() => { expect(b.describeCredentials).toHaveBeenCalledWith(['LDAP_BIND_PASSWORD']) })

    // A password written on another surface changes no settings section; the forwarded event re-reads it.
    b.describeCredentials.mockResolvedValueOnce({ ok: true, value: { LDAP_BIND_PASSWORD: { configured: true, writable: true } } })
    b.remote.emit('credentials/reference-updated', ['LDAP_BIND_PASSWORD'])
    await vi.waitFor(() => { expect(form.hooks.ldapForm.getSnapshot().password.configured).toBe(true) })

    await fiber.dispose()
    expect(b.slots.entries('sidebar.footer.action')).toHaveLength(0)
    expect(section(b.slots)).toBeUndefined()
    b.describeCredentials.mockClear()
    b.remote.emit('credentials/reference-updated', ['LDAP_BIND_PASSWORD'])
    expect(b.describeCredentials).not.toHaveBeenCalled()
  })

  it('registers no section while the Host does not serve the row', async () => {
    const b = await bench(['other'])
    await b.ctx.plugin({ inject: [...inject], apply }).await()
    await vi.waitFor(() => { expect(b.describeSettings).toHaveBeenCalled() })
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(section(b.slots)).toBeUndefined()
    expect(b.slots.entries('sidebar.footer.action')).toHaveLength(1)
  })

  it('keeps the sign-out action without the credentials Remote', async () => {
    const b = await bench(['authentication-ldap'], false)
    await b.ctx.plugin({ inject: [...inject], apply }).await()
    expect(b.slots.entries('sidebar.footer.action')).toHaveLength(1)
    await vi.waitFor(() => { expect(b.describeSettings).toHaveBeenCalled() })
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(section(b.slots)).toBeUndefined()
  })
})
