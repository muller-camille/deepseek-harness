import { Context } from '@deepseek-ai/cordis'
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { stubConfigForm } from '@deepseek-ai/dsh-client-test-runtime'
import { SlotRegistry } from '@deepseek-ai/dsh-client-ui-renderer/client'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { apply, inject } from '../src/client/index.ts'
import { LdapSettings } from '../src/client/LdapSettings.tsx'
import { SignOut, type SignOutInjected } from '../src/client/SignOut.tsx'
import type { LdapSettingsInjected } from '../src/client/settings-form.ts'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('authentication-ldap browser plugin', () => {
  it('registers the sign-out action and the row settings page, and removes them on unload', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ username: 'alice' }))))
    const ctx = new Context()
    onTestFinished(() => ctx.fiber.dispose())
    await ctx.plugin(SlotRegistry).await()
    const slots = ctx.get('slots') as SlotRegistry
    slots.register({
      name: 'root',
      children: {
        'sidebar.footer.action': { kind: 'list', scope: 'root' },
        'plugins.row.config': { kind: 'keyed', scope: 'root' },
      },
    } as never, () => null)
    ctx.provide('locale', new LocaleRuntime(ctx))
    ctx.locale.setLocale('en')
    const scope = stubConfigForm()
    const get = vi.fn(() => scope.scope)
    ctx.provide('configForms', { get } as never)
    expect(inject).toEqual(['slots', 'locale', 'configForms'])
    const fiber = ctx.plugin({ inject: [...inject], apply })
    await fiber.await()
    expect(get).toHaveBeenCalledWith('authentication-ldap')
    const footer = slots.entries('sidebar.footer.action')[0]
    expect(footer?.component).toBe(SignOut)
    const footerFace: object | undefined = footer?.inject?.()
    const face = footerFace as SignOutInjected
    await vi.waitFor(() => { expect(face.hooks.ldapUser.getSnapshot()).toBe('alice') })
    const page = slots.entries('plugins.row.config')[0]
    expect(page?.component).toBe(LdapSettings)
    expect(page?.options).toMatchObject({ key: '@deepseek-ai/dsh-authentication-ldap#authentication-ldap' })
    const pageFace: object | undefined = page?.inject?.()
    const form = pageFace as LdapSettingsInjected
    expect(form.hooks.ldapForm.getSnapshot().available).toBe(false)
    await fiber.dispose()
    expect(slots.entries('sidebar.footer.action')).toHaveLength(0)
    expect(slots.entries('plugins.row.config')).toHaveLength(0)
    expect(scope.listenerCount()).toBe(0)
  })
})
