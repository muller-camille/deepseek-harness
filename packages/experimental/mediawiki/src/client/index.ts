/** Browser plugin for the MediaWiki tools: the row page on the Plugins page that edits the wikis and limits. */

import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import { SettingsListPageForm } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type {} from '@deepseek-ai/dsh-client-ui-plugin-manager/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import { de, en, es, fr, ja, NS, pt, ru, zh, type MediaWikiKey } from './locales.ts'
import { WIKI_SETTINGS } from './settings.ts'
import { WikiSettings } from './WikiSettings.tsx'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    'mediawiki': MediaWikiKey
  }
}

export type { WikiSettingsProps } from './WikiSettings.tsx'

/** Services required before activation. */
export const inject = ['slots', 'locale', 'configForms']

/** The profile entry id the package's patch inserts, which names the row's settings namespace. */
const ROW = 'mediawiki'

/**
 * Register the dictionaries and the row page that edits the wikis and the limits.
 * @param ctx - browser context carrying slots, locale, and configuration forms.
 */
export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en, ja, es, fr, de, ru, pt }), 'mediawiki: browser dictionaries')
  const page = new SettingsListPageForm(ctx.configForms.get(ROW), WIKI_SETTINGS)
  ctx.effect(() => () => { page.dispose() }, 'mediawiki: settings page')
  ctx.slots.inject('plugins.row.config', () => ctx.slots.register({
    name: 'plugins.row.config', key: `@deepseek-ai/dsh-mediawiki#${ROW}`, locale: NS, inject: () => page.inject(),
  }, WikiSettings))
}
