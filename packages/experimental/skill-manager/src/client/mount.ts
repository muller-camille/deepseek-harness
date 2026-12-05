/** The Skills page and its sidebar entry over the generated `skillManager` Remote. */
import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-remote-access/client'
import type {} from '@deepseek-ai/dsh-api-remotes/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type { MainPanelId } from '@deepseek-ai/dsh-client-ui-layout/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type {} from '@deepseek-ai/dsh-skill-manager/remote'
import type { TypertRemoteContribution } from '@deepseek-ai/dsh-typert-protocol'
import { de, en, es, fr, ja, NS, pt, ru, zh } from './locales.ts'
import { SkillsController } from './skills-store.ts'
import { SkillsPage } from './SkillsPage.tsx'
import { SkillsPanelIcon } from './SkillsPanelIcon.tsx'

/** The page's key in `main` and its entry's id in `sidebar.panellist`. */
export const PANEL_ID = 'skills' as MainPanelId

/** The entry's place in the sidebar's panel list, after Plugins (0), Tasks (10), and Reviews (20). */
const PANEL_ORDER = 30

/** Services the page, its entry, and its Remote need. */
export const inject = ['slots', 'locale', 'remote', 'remoteAccess']

/**
 * Register the dictionaries, mount the `skillManager` Remote, and, once its namespace exists, contribute the Skills
 * page and its sidebar entry while the current Peer may list skills.
 * @param ctx - the browser plugin context.
 * @param contribution - the generated `skillManager` Remote definitions.
 * @returns the disposer that withdraws the page and closes its stream before the Remote.
 */
export async function mountSkillManager(ctx: ClientContext, contribution: TypertRemoteContribution): Promise<() => Promise<void>> {
  ctx.effect(() => ctx.locale.register(NS, { zh, en, ja, es, fr, de, ru, pt }), 'skill-manager: dictionaries')
  const t = ctx.locale.bind(NS)
  const unmountRemote = await ctx.remote.$mount(contribution)
  const page = ctx.inject(['remote.skillManager'], (scope) => {
    const controller = new SkillsController(scope)
    scope.effect(() => async () => { await controller.dispose() }, 'skill-manager: skills stream')
    const face = controller.face()
    scope.remoteAccess.whenAccess('skillManager/listSkills', function* () {
      yield scope.slots.inject('main', () => scope.slots.register({
        name: 'main', key: PANEL_ID, locale: NS, inject: () => face,
      }, SkillsPage))
      yield scope.slots.inject('sidebar.panellist', () => scope.slots.register({
        name: 'sidebar.panellist', id: PANEL_ID, order: PANEL_ORDER, locale: NS, label: () => t('panel'),
      }, SkillsPanelIcon))
    })
  })
  return async () => {
    await page.dispose()
    await unmountRemote()
  }
}
