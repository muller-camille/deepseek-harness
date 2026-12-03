/** Browser plugin showing the model server's progress on the running compaction row. */

import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-chat/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { ProgressSource } from './progress-source.ts'
import { ProgressText, type ProgressTextInjected } from './ProgressText.tsx'
import { de, en, es, fr, ja, NS, pt, ru, zh, type CompactionProgressKey } from './locales.ts'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    'compaction-progress': CompactionProgressKey
  }
}

export type { ProgressTextInjected, ProgressTextProps } from './ProgressText.tsx'
export { ProgressSource, type ProgressFetch } from './progress-source.ts'

/** Services required before activation. */
export const inject = ['slots', 'locale']

/** Entry id of the progress text in `conversation.chat.compaction.progress`. */
const ENTRY_ID = '@deepseek-ai/dsh-compaction-progress'

/**
 * Register the dictionaries and the progress entry of the running compaction row.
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
}
