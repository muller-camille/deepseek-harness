/** Harness identity occupants: the profile-gated sidebar brand slots and the blank home's empty mark. */
import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import { HarnessBrandMark, HarnessBrandName, NoHeroMark } from './Brand.tsx'
import { de, en, es, fr, ja, NS, pt, ru, zh, type BrandKey } from './locales.ts'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    /** Brand copy of the sidebar name. */
    'ui-brand-official': BrandKey
  }
}

/** Required services: the UI slot registry and the locale registry for the brand name. */
export const inject = ['slots', 'locale']

/**
 * Register the brand copy and leave the blank home without a mark; an `official` build also shows the Harness name in
 * the expanded sidebar and the H monogram in the collapsed rail. Other builds keep the sidebar's local-build fallbacks.
 * @param ctx - browser context carrying the slot and locale registries.
 */
export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en, ja, es, fr, de, ru, pt }), 'ui-brand-official: browser dictionaries')
  ctx.slots.inject('conversation.hero.brand.mark', () => ctx.slots.register({ name: 'conversation.hero.brand.mark' }, NoHeroMark))
  if (process.env.DSH_CLIENT_BUILD_PROFILE !== 'official') return
  ctx.slots.inject('sidebar.brand.mark', () =>
    ctx.slots.inject('sidebar.brand.name', function* () {
      yield ctx.slots.register({ name: 'sidebar.brand.mark' }, HarnessBrandMark)
      yield ctx.slots.register({ name: 'sidebar.brand.name', locale: NS }, HarnessBrandName)
    }))
}
