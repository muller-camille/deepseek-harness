/**
 * Browser plugin for result emails: the Email me the result and Stop emailing results actions in the conversation
 * menus, shown while Settings has result emails on, and the Email results section in Settings.
 */

import type { Context as ClientContext } from '@deepseek-ai/cordis'
// Type-only: the ctx.remote Context merge, its credentials namespace, and the forwarded-event key face.
import type {} from '@deepseek-ai/dsh-api-remotes/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-context-menu/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import { IconMailUnreadOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import { EmailNotificationsApi } from './api.ts'
import { EmailSettings } from './EmailSettings.tsx'
import { en, NS, type EmailNotificationsKey } from './locales.ts'
import { EmailSettingsForm, type EmailSettings as EmailSettingsFields } from './settings-form.ts'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    'email-notifications': EmailNotificationsKey
  }
}

export type { EmailSettingsProps } from './EmailSettings.tsx'

export const inject = ['slots', 'locale', 'contextMenus', 'configForms', 'remote']

/** The settings namespace: the profile entry id of the plugin row. */
const SETTINGS_NS = 'email-notifications'

/** The Settings section id and its place after LDAP sign-in. */
const SECTION = { id: 'email-results', order: 40 } as const

/** Menu order after the export and share actions. */
const MENU_ORDER = 120

const ICON_KEY = 'email-notifications.email'

/**
 * Register the dictionaries, the conversation menu actions, and, while the Host serves the row's settings and the
 * credentials Remote, the Settings section.
 * @param ctx - browser context carrying slots, locale, the context menu registry, configuration forms, and the Remote.
 */
export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { en }), 'email-notifications: browser dictionaries')
  const t = ctx.locale.bind(NS)
  const api = new EmailNotificationsApi()
  ctx.slots.inject('contextMenu.icon', () => ctx.slots.register({ name: 'contextMenu.icon', key: ICON_KEY }, IconMailUnreadOutlineRegular))
  for (const target of ['sessionHeader', 'session'] as const) {
    ctx.effect(() => ctx.contextMenus.register({
      id: `email-notifications.${target}`, target, order: MENU_ORDER,
      observe: () => [ctx.locale],
      // The Host answers per opening, so a change in Settings or another browser shows at the next opening.
      resolve: async ({ sessionId }, signal) => {
        const state = await api.subscription(sessionId, signal)
        if (state === undefined || !state.enabled) return []
        return [{
          id: 'email', label: t(state.subscribed ? 'menu.unsubscribe' : 'menu.subscribe'), icon: { key: ICON_KEY },
          failureLabel: t('menu.failed'),
          run: async () => {
            const next = await api.subscribe({ sessionId, subscribed: !state.subscribed })
            if (next === undefined) {
              throw /* plain-error: The menu registry discards the rejection and shows failureLabel. */ new Error('email-notifications: the Host refused the change')
            }
            ctx.contextMenus.notify(t(next.subscribed ? 'menu.subscribed' : 'menu.unsubscribed'), true)
          },
        }]
      },
    }), `email-notifications: ${target} action`)
  }
  ctx.inject(['remote:credentials'], (scope) => {
    const form = new EmailSettingsForm(scope.configForms.get<EmailSettingsFields>(SETTINGS_NS), scope.remote.credentials, api)
    scope.effect(() => () => { form.dispose() }, 'email-notifications: settings form')
    // A password written on another surface changes no settings section; this event is the only signal of it.
    scope.effect(
      () => scope.remote.$on('credentials/reference-updated', (ref) => { form.refreshCredential(ref) }),
      'email-notifications: credential invalidations',
    )
    scope.effect(() => scope.configForms.whileServed([SETTINGS_NS], () => scope.slots.inject('settings.section', () => scope.slots.register({
      name: 'settings.section', ...SECTION, label: () => t('settings.title'), locale: NS, inject: () => form.inject(),
    }, EmailSettings))), 'email-notifications: settings section')
  })
}
