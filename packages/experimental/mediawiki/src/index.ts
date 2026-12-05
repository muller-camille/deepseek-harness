/**
 * Tools that search and read articles on the user's MediaWiki sites, such as a local Wikipedia mirror, through each
 * wiki's `api.php`. Requests carry no credentials, so each wiki must allow anonymous reading. Every setting can be
 * edited in Settings and applies without a restart.
 * @module @deepseek-ai/dsh-mediawiki
 */

import type { Context } from '@deepseek-ai/cordis'
// Type-only: the Loader's `loader/volatile-update` event.
import type {} from '@deepseek-ai/cordis-plugin-loader'
import type {} from '@deepseek-ai/dsh-tools'
import { MediaWikiClient } from './client.ts'
import type { Config, WikiConfig } from './config.ts'
import { registerWikiTools } from './tools.ts'

export { Config, type WikiConfig } from './config.ts'
export { MediaWikiError, type MediaWikiErrorCode } from './error.ts'

/** Cordis identity for the MediaWiki tools. */
export const name = 'mediawiki'

/** Services required before activation. */
export const inject = ['tools']

/** One configured wiki and the client that reads it. */
interface OpenWiki {
  readonly config: WikiConfig
  readonly client: MediaWikiClient
}

/**
 * Register `wiki_search`, `wiki_read`, and their prompt guidance for the configured wikis, each read through its own
 * client. A settings change replaces the client of a wiki whose address changed and re-registers the tools when the
 * wikis they name or the search limit change; the request timeout and the output limit apply to the next call.
 * @param ctx - context providing the tool and system-prompt registries.
 * @param config - the wikis and limits, as volatile references.
 */
export function apply(ctx: Context, config: Config): void {
  const open = new Map<string, OpenWiki>()
  let tools: Array<() => void> = []
  let definitions: string | undefined
  const reconcile = (): void => {
    const wikis = config.wikis.get()
    const ids = new Set(wikis.map(wiki => wiki.id))
    for (const id of open.keys()) if (!ids.has(id)) open.delete(id)
    for (const wiki of wikis) {
      const current = open.get(wiki.id)
      const client = current !== undefined && current.config.apiUrl === wiki.apiUrl
        ? current.client
        : new MediaWikiClient({ wiki: wiki.id, apiUrl: wiki.apiUrl, timeoutMs: () => config.timeoutMs.get() })
      open.set(wiki.id, { config: wiki, client })
    }
    const named = wikis.map(wiki => ({ id: wiki.id, description: wiki.description }))
    const searchLimit = config.searchLimit.get()
    // The definitions name the ids, the descriptions, and the search limit; an unchanged set keeps the registrations.
    const next = named.length === 0 ? '' : JSON.stringify({ named, searchLimit })
    if (next === definitions) return
    definitions = next
    for (const dispose of tools.splice(0)) dispose()
    if (named.length === 0) {
      ctx.logger.info('mediawiki: no wikis are configured, so the wiki tools are not offered; add one under wikis')
      return
    }
    tools = registerWikiTools(ctx, {
      wikis: named, searchLimit, client: id => open.get(id)?.client, maxContentChars: () => config.maxContentChars.get(),
    })
  }
  ctx.effect(() => {
    reconcile()
    return () => { for (const dispose of tools.splice(0)) dispose() }
  }, 'mediawiki.runtime')
  ctx.on('loader/volatile-update', reconcile)
}
