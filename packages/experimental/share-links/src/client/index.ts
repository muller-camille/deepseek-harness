/** Browser plugin adding "Share read-only link" to conversation, file, and folder menus, and the share dialog. */

import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-context-menu/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import { IconShareOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import { ShareLinksController } from './controller.ts'
import { ShareDialog, type ShareDialogInjected } from './ShareDialog.tsx'
import { de, en, es, fr, ja, NS, pt, ru, zh, type ShareLinksKey } from './locales.ts'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    'share-links': ShareLinksKey
  }
}

export type { ShareDialogState, ShareDialogView, ShareLinkState, ShareListState } from './controller.ts'
export type { ShareDialogInjected, ShareDialogProps } from './ShareDialog.tsx'

export const inject = ['slots', 'locale', 'contextMenus']

/** Menu order after the Session Header's export actions. */
const MENU_ORDER = 110

const ICON_KEY = 'share-links.share'

/**
 * Register the share menu actions, their icon, the dictionaries, and the dialog overlay.
 * @param ctx - browser context carrying slots, locale, and the context menu registry.
 */
export function apply(ctx: ClientContext): void {
  const controller = new ShareLinksController()
  ctx.effect(() => async () => { await controller.dispose() }, 'share-links: dialog lifecycle')
  ctx.effect(() => ctx.locale.register(NS, { zh, en, ja, es, fr, de, ru, pt }), 'share-links: browser dictionaries')
  const t = ctx.locale.bind(NS)
  ctx.slots.inject('contextMenu.icon', () => ctx.slots.register({ name: 'contextMenu.icon', key: ICON_KEY }, IconShareOutlineRegular))
  for (const target of ['sessionHeader', 'session'] as const) {
    ctx.effect(() => ctx.contextMenus.register({
      id: `share-links.${target}`, target, order: MENU_ORDER,
      observe: () => [ctx.locale],
      resolve: ({ sessionId }) => [{
        id: 'share', label: t('menu.share'), icon: { key: ICON_KEY },
        run: () => { void controller.share({ target: 'session', sessionId }) },
      }],
    }), `share-links: ${target} action`)
  }
  for (const target of ['file', 'directory'] as const) {
    ctx.effect(() => ctx.contextMenus.register({
      id: `share-links.${target}`, target, order: MENU_ORDER,
      observe: () => [ctx.locale],
      resolve: ({ sessionId, path }) => [{
        id: 'share', label: t('menu.share'), icon: { key: ICON_KEY },
        run: () => { void controller.share({ target: 'path', sessionId, path }) },
      }],
    }), `share-links: ${target} action`)
  }
  ctx.slots.inject('shell.overlay', () => ctx.slots.register({
    name: 'shell.overlay',
    id: 'share-links.dialog',
    locale: NS,
    inject: (): ShareDialogInjected => ({
      hooks: { shareDialog: controller.store },
      close: () => { controller.close() },
      copy: (share) => { void controller.copy(share) },
      stop: (share) => { void controller.stop(share) },
      showList: () => { void controller.showList() },
      linkOf: share => controller.linkOf(share),
    }),
  }, ShareDialog))
}
