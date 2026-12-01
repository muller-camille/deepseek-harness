/** Browser plugin for LDAP sign-in: the sidebar sign-out action and the row's settings page on the Plugins page. */

import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-plugin-manager/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import { LdapSettings } from './LdapSettings.tsx'
import { de, en, es, fr, ja, NS, pt, ru, zh, type LdapKey } from './locales.ts'
import { LdapSettingsForm, type LdapSettings as LdapSettingsFields } from './settings-form.ts'
import { SessionUser } from './session-user.ts'
import { SignOut, type SignOutInjected } from './SignOut.tsx'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    'authentication-ldap': LdapKey
  }
}

export type { LdapSettingsProps } from './LdapSettings.tsx'
export type { SignOutInjected, SignOutProps } from './SignOut.tsx'

export const inject = ['slots', 'locale', 'configForms']

/** The bundle package and row id whose Plugins page carries the settings. */
const ROW_KEY = '@deepseek-ai/dsh-authentication-ldap#authentication-ldap'

/** The settings namespace: the profile entry id of the plugin row. */
const SETTINGS_NS = 'authentication-ldap'

/**
 * Register the dictionaries, the sidebar sign-out action, and the settings page.
 * @param ctx - browser context carrying slots, locale, and configuration forms.
 */
export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en, ja, es, fr, de, ru, pt }), 'authentication-ldap: browser dictionaries')
  const user = new SessionUser()
  ctx.effect(() => {
    void user.load()
    return () => { user.dispose() }
  }, 'authentication-ldap: signed-in user')
  ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({
    name: 'sidebar.footer.action',
    id: 'authentication-ldap.sign-out',
    locale: NS,
    inject: (): SignOutInjected => ({ hooks: { ldapUser: user.store } }),
  }, SignOut))
  const form = new LdapSettingsForm(ctx.configForms.get<LdapSettingsFields>(SETTINGS_NS))
  ctx.effect(() => () => { form.dispose() }, 'authentication-ldap: settings form')
  ctx.slots.inject('plugins.row.config', () => ctx.slots.register({
    name: 'plugins.row.config', key: ROW_KEY, locale: NS, inject: () => form.inject(),
  }, LdapSettings))
}
