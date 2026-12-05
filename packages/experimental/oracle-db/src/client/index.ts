/** Browser plugin for the Oracle database tools: the row page on the Plugins page that edits the databases and limits. */

import type { Context as ClientContext } from '@deepseek-ai/cordis'
// Type-only: the ctx.remote Context merge, its credentials namespace, and the forwarded-event key face.
import type {} from '@deepseek-ai/dsh-api-remotes/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import { SettingsListPageForm } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type {} from '@deepseek-ai/dsh-client-ui-plugin-manager/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import { de, en, es, fr, ja, NS, pt, ru, zh, type OracleDbKey } from './locales.ts'
import { OracleSettings } from './OracleSettings.tsx'
import { ORACLE_SETTINGS } from './settings.ts'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    'oracle-db': OracleDbKey
  }
}

export type { OracleSettingsProps } from './OracleSettings.tsx'

/** Services required before activation. */
export const inject = ['slots', 'locale', 'configForms', 'remote']

/** The profile entry id the package's patch inserts, which names the row's settings namespace. */
const ROW = 'oracle-db'

/**
 * Register the dictionaries and, while the credentials Remote is mounted, the row page that edits the databases,
 * stores their passwords, and edits the limits.
 * @param ctx - browser context carrying slots, locale, configuration forms, and the Remote.
 */
export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en, ja, es, fr, de, ru, pt }), 'oracle-db: browser dictionaries')
  ctx.inject(['remote.credentials'], (scope) => {
    const page = new SettingsListPageForm(scope.configForms.get(ROW), ORACLE_SETTINGS, scope.remote.credentials)
    scope.effect(() => () => { page.dispose() }, 'oracle-db: settings page')
    // A password written on another surface changes no settings section; this event is the only signal of it.
    scope.effect(
      () => scope.remote.$on('credentials/reference-updated', (ref) => { page.refreshCredential(ref) }),
      'oracle-db: credential invalidations',
    )
    scope.slots.inject('plugins.row.config', () => scope.slots.register({
      name: 'plugins.row.config', key: `@deepseek-ai/dsh-oracle-db#${ROW}`, locale: NS, inject: () => page.inject(),
    }, OracleSettings))
  })
}
