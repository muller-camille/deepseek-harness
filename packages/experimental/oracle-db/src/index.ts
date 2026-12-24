/**
 * Read-only Oracle database tools for the model: browse the data dictionary and run SELECT queries on any of the
 * configured databases. node-oracledb runs in its pure-JavaScript Thin mode, so the host needs no Oracle client
 * libraries. Each password stays out of configuration and is read from the credential store, or the launch
 * environment, for each connection attempt. Every setting can be edited in Settings and applies without a restart.
 * @module @deepseek-ai/dsh-oracle-db
 */

import type { Context } from '@deepseek-ai/cordis'
// Type-only: the Loader's `loader/volatile-update` event.
import type {} from '@deepseek-ai/cordis-plugin-loader'
import { credentialRef, resolveCredentialRef } from '@deepseek-ai/dsh-credentials'
import type {} from '@deepseek-ai/dsh-tools'
import { OracleClient } from './client.ts'
import type { OracleDriver } from './driver.ts'
import type { Config, OracleDatabaseConfig } from './config.ts'
import { registerOracleTools, type OracleToolLimits } from './tools.ts'

export { Config, type OracleDatabaseConfig } from './config.ts'
export { OracleDbError, type OracleDbErrorCode } from './error.ts'

/** Cordis identity for the Oracle database tools. */
export const name = 'oracle-db'

/** Services required before activation; the credentials service is optional. */
export const inject = ['tools']

/** node-oracledb, imported on the first query, so the plugin loads where the driver cannot, such as the Web preview's worker. */
async function loadDriver(): Promise<OracleDriver> {
  return (await import('oracledb')).default
}

/** One configured database and the client that owns its session pool. */
interface OpenDatabase {
  readonly config: OracleDatabaseConfig
  readonly client: OracleClient
}

/** What a client depends on beyond its database entry; a change rebuilds every client. */
interface PoolSettings {
  readonly queryTimeoutMs: number
  readonly poolMax: number
}

function sameConnection(left: OracleDatabaseConfig, right: OracleDatabaseConfig): boolean {
  return left.connectString === right.connectString && left.user === right.user && left.passwordEnv === right.passwordEnv
}

/**
 * Register `oracle_schema`, `oracle_query`, and their prompt guidance for the configured databases, each backed by
 * one session pool that opens on first use. A settings change rebuilds only the clients whose connection changed,
 * re-registers the tools when the databases they name or the row limit change, and closes a removed or replaced
 * client after its running queries stop. Unloading closes every client.
 * @param ctx - context providing the tool and system-prompt registries.
 * @param config - the databases and limits, as volatile references.
 */
export function apply(ctx: Context, config: Config): void {
  const open = new Map<string, OpenDatabase>()
  const closing = new Set<Promise<void>>()
  let pool: PoolSettings | undefined
  let tools: Array<() => void> = []
  let definitions: string | undefined
  const limits = (): OracleToolLimits => ({
    maxRows: config.maxRows.get(), maxCellChars: config.maxCellChars.get(), maxOutputChars: config.maxOutputChars.get(),
  })
  const retire = (client: OracleClient): void => {
    const closed = client.close().finally(() => { closing.delete(closed) })
    closing.add(closed)
  }
  const connect = (database: OracleDatabaseConfig, settings: PoolSettings): OracleClient => {
    const passwordRef = credentialRef(database.passwordEnv)
    return new OracleClient(loadDriver, {
      database: database.id,
      connectString: database.connectString,
      user: database.user,
      passwordRef,
      callTimeoutMs: settings.queryTimeoutMs,
      poolMax: settings.poolMax,
      password: () => resolveCredentialRef(ctx, passwordRef),
      warn: (message) => { ctx.logger.warn(message) },
    })
  }
  const reconcile = (): void => {
    const databases = config.databases.get()
    const settings: PoolSettings = { queryTimeoutMs: config.queryTimeoutMs.get(), poolMax: config.poolMax.get() }
    const rebuild = pool?.queryTimeoutMs !== settings.queryTimeoutMs || pool.poolMax !== settings.poolMax
    pool = settings
    const ids = new Set(databases.map(database => database.id))
    for (const [id, entry] of open) {
      if (ids.has(id)) continue
      open.delete(id)
      retire(entry.client)
    }
    for (const database of databases) {
      const current = open.get(database.id)
      if (current !== undefined && !rebuild && sameConnection(current.config, database)) {
        open.set(database.id, { config: database, client: current.client })
        continue
      }
      if (current !== undefined) retire(current.client)
      open.set(database.id, { config: database, client: connect(database, settings) })
    }
    const named = databases.map(database => ({ id: database.id, description: database.description }))
    const maxRows = config.maxRows.get()
    // The definitions name the ids, the descriptions, and the row limit; an unchanged set keeps the registrations.
    const next = named.length === 0 ? '' : JSON.stringify({ named, maxRows })
    if (next === definitions) return
    definitions = next
    for (const dispose of tools.splice(0)) dispose()
    if (named.length === 0) {
      ctx.logger.info('oracle-db: no databases are configured, so the Oracle tools are not offered; add one under databases')
      return
    }
    tools = registerOracleTools(ctx, { databases: named, maxRows, client: id => open.get(id)?.client, limits })
  }
  ctx.effect(function* () {
    yield async () => {
      for (const entry of open.values()) retire(entry.client)
      open.clear()
      await Promise.all(closing)
    }
    reconcile()
    yield () => { for (const dispose of tools.splice(0)) dispose() }
  }, 'oracle-db.runtime')
  ctx.on('loader/volatile-update', reconcile)
}
