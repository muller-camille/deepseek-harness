/**
 * Skill manager, browser half: the **Skills** sidebar entry and the page it opens in the main column. The page lists
 * every skill the Host's skill registry resolves, and creates, edits, and deletes the skills of the managed root
 * through the Host's `skillManager` Remote.
 */
import type { Context as ClientContext } from '@deepseek-ai/cordis'
import remote from '@deepseek-ai/dsh-skill-manager/remote'
import { mountSkillManager } from './mount.ts'

export { inject } from './mount.ts'

/**
 * Contribute the Skills page and its sidebar entry for this plugin's lifetime.
 * @param ctx - the browser plugin context.
 * @returns the disposer that withdraws the page before the generated Remote.
 */
export async function apply(ctx: ClientContext): Promise<() => Promise<void>> {
  return await mountSkillManager(ctx, remote)
}
