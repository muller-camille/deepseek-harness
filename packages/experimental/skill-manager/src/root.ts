/** Where the skill manager keeps the skills it writes. */

import { join, resolve } from 'node:path'
import { expandHomePath, resolveDshHome } from '@deepseek-ai/dsh-home-paths'
import type { Config } from './index.ts'

/**
 * Resolve the managed root: the configured folder, or the user skill root of the filesystem skill provider.
 * @param config - the plugin configuration.
 * @param env - environment that `$DSH_HOME` is read from.
 * @returns the absolute managed root.
 */
export function resolveManagedRoot(config: Config, env: Record<string, string | undefined> = process.env): string {
  return config.root === undefined ? join(resolveDshHome(undefined, env), 'skills') : resolve(expandHomePath(config.root))
}
