/** Browser plugin for LDAP sign-in: the sidebar sign-out action and the LDAP sign-in section in Settings. */

import type { Context as ClientContext } from '@deepseek-ai/cordis'
// Type-only: the ctx.remote Context merge, its credentials namespace, and the forwarded-event key face.
import type {} from '@deepseek-ai/dsh-api-remotes/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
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

export const inject = ['slots', 'locale', 'configForms', 'remote']

/** The settings namespace: the profile entry id of the plugin row. */
const SETTINGS_NS = 'authentication-ldap'

/** The Settings section id and its place after Remote connection. */
const SECTION = { id: 'ldap-sign-in', order: 30 } as const

/**
 * Register the dictionaries and the sidebar sign-out action, and, while the Host serves the row's settings and the
 * credentials Remote, the Settings section.
 * @param ctx - browser context carrying slots, locale, configuration forms, and the Remote.
 */
export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en, ja, es, fr, de, ru, pt }), 'authentication-ldap: browser dictionaries')
  const t = ctx.locale.bind(NS)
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
  ctx.inject(['remote.credentials'], (scope) => {
    const form = new LdapSettingsForm(scope.configForms.get<LdapSettingsFields>(SETTINGS_NS), scope.remote.credentials)
    scope.effect(() => () => { form.dispose() }, 'authentication-ldap: settings form')
    // A password written on another surface changes no settings section; this event is the only signal of it.
    scope.effect(
      () => scope.remote.$on('credentials/reference-updated', (ref) => { form.refreshCredential(ref) }),
      'authentication-ldap: credential invalidations',
    )
    scope.effect(() => scope.configForms.whileServed([SETTINGS_NS], () => scope.slots.inject('settings.section', () => scope.slots.register({
      name: 'settings.section', ...SECTION, label: () => t('settings.title'), locale: NS, inject: () => form.inject(),
    }, LdapSettings))), 'authentication-ldap: settings section')
  })
}
