/**
 * Browser plugin showing the model server's progress on the running compaction row, and the row page on the Plugins
 * page that edits the servers and timings.
 */

import type { Context as ClientContext } from '@deepseek-ai/cordis'
// Type-only: the ctx.remote Context merge, its credentials namespace, and the forwarded-event key face.
import type {} from '@deepseek-ai/dsh-api-remotes/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-chat/client'
import { SettingsListPageForm } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type {} from '@deepseek-ai/dsh-client-ui-plugin-manager/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { ProgressSource } from './progress-source.ts'
import { ProgressSettings } from './ProgressSettings.tsx'
import { ProgressText, type ProgressTextInjected } from './ProgressText.tsx'
import { de, en, es, fr, ja, NS, pt, ru, zh, type CompactionProgressKey } from './locales.ts'
import { PROGRESS_SETTINGS } from './settings.ts'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    'compaction-progress': CompactionProgressKey
  }
}

export type { ProgressSettingsProps } from './ProgressSettings.tsx'
export type { ProgressTextInjected, ProgressTextProps } from './ProgressText.tsx'
export { ProgressSource, type ProgressFetch } from './progress-source.ts'

/** Services required before activation. */
export const inject = ['slots', 'locale']

/** Entry id of the progress text in `conversation.chat.compaction.progress`. */
const ENTRY_ID = '@deepseek-ai/dsh-compaction-progress'

/** The profile entry id the package's patch inserts, which names the row's settings namespace. */
const ROW = 'compaction-progress'

/**
 * Register the dictionaries and the progress entry of the running compaction row, and, while the configuration
 * forms and the credentials Remote are mounted, the row page that edits the servers, stores their API keys, and
 * edits the timings.
 * @param ctx - browser context carrying slots and locale.
 */
export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en, ja, es, fr, de, ru, pt }), 'compaction-progress: browser dictionaries')
  const sources = new Map<SessionId, ProgressSource>()
  ctx.effect(() => () => {
    for (const source of sources.values()) source.dispose()
    sources.clear()
  }, 'compaction-progress: progress sources')
  const sourceOf = (sessionId: SessionId): ProgressSource => {
    let source = sources.get(sessionId)
    if (source === undefined) {
      source = new ProgressSource(sessionId, (input, init) => fetch(input, init))
      sources.set(sessionId, source)
    }
    return source
  }
  const formatCount = (value: number): string => {
    const active = ctx.locale.getLocale().active
    return new Intl.NumberFormat(active === 'zh' ? 'zh-CN' : active).format(value)
  }
  ctx.slots.inject('conversation.chat.compaction.progress', () => ctx.slots.register({
    name: 'conversation.chat.compaction.progress',
    id: ENTRY_ID,
    locale: NS,
    inject: (sessionId: SessionId): ProgressTextInjected => ({ hooks: { compactionProgress: sourceOf(sessionId) }, formatCount }),
  }, ProgressText))
  ctx.inject(['configForms', 'remote', 'remote.credentials'], (scope) => {
    const page = new SettingsListPageForm(scope.configForms.get(ROW), PROGRESS_SETTINGS, scope.remote.credentials)
    scope.effect(() => () => { page.dispose() }, 'compaction-progress: settings page')
    // An API key written on another surface changes no settings section; this event is the only signal of it.
    scope.effect(
      () => scope.remote.$on('credentials/reference-updated', (ref) => { page.refreshCredential(ref) }),
      'compaction-progress: credential invalidations',
    )
    scope.slots.inject('plugins.row.config', () => scope.slots.register({
      name: 'plugins.row.config', key: `@deepseek-ai/dsh-compaction-progress#${ROW}`, locale: NS, inject: () => page.inject(),
    }, ProgressSettings))
  })
}
