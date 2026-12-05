/**
 * Compaction progress: while a compaction summary request runs on a configured model server, read that server's
 * `GET /progress` every poll interval and serve the latest reading for the Session at the owner-only
 * `GET /api/compaction.progress?session=<id>`; the browser plugin shows it on the running compaction row. The
 * plugin contacts only the configured progress URLs, and only while a summary request to their provider runs. Through
 * the pi-ai provider adapter, each summary request also carries an `X-Request-Id` header, so a server that reports
 * `request_id` per slot is matched by id instead of by time.
 * @module @deepseek-ai/dsh-compaction-progress
 */

import { randomUUID } from 'node:crypto'
import type { Context } from '@deepseek-ai/cordis'
// Type-only: the Loader's `loader/volatile-update` event.
import type {} from '@deepseek-ai/cordis-plugin-loader'
import { brandString } from '@deepseek-ai/dsh-brand'
import { credentialRef, normalizeApiKey, resolveCredentialRef } from '@deepseek-ai/dsh-credentials'
import type {} from '@deepseek-ai/dsh-client-connection'
import type {} from '@deepseek-ai/dsh-compaction-basic'
import type {} from '@deepseek-ai/dsh-llm'
import type {} from '@deepseek-ai/dsh-llm-pi-ai'
import type { Config, ProgressServerConfig } from './config.ts'
import { COMPACTION_PROGRESS_PATH } from './routes.ts'
import {
  describeFailure, readProgress, REQUEST_ID_HEADER, type ApiKeyResult, type ProgressServer, type RequestId,
} from './server.ts'
import type { CompactionProgressResponse } from './types.ts'
import { ProgressWatcher } from './watcher.ts'

export { Config, type ProgressServerConfig } from './config.ts'
export type * from './types.ts'

/** Cordis identity of the compaction progress plugin. */
export const name = 'compaction-progress'

/** Services required before activation. */
export const inject = ['connection']

interface ConfiguredServer extends ProgressServer {
  readonly apiKeyEnv: string | undefined
}

/**
 * Read servers during compaction summary requests and register the progress route. A settings change applies
 * without a reload: running requests follow their provider's current server, and the timings apply from the next
 * reading.
 * @param ctx - Host context carrying the Connection.
 * @param config - servers, poll interval, and reading budget, as volatile references.
 */
export function apply(ctx: Context, config: Config): void {
  const servers = new Map<string, ConfiguredServer>()
  const watcher = new ProgressWatcher<ConfiguredServer>({
    pollIntervalMs: () => config.pollIntervalMs.get(),
    now: Date.now,
    requestId: () => brandString<RequestId>(randomUUID()),
    read: (server, request, signal) => readProgress(
      { fetch: (url, init) => fetch(url, init), timeoutMs: config.requestTimeoutMs.get() }, server, request, Date.now, signal,
    ),
    onFailure: (server, failure) => {
      ctx.logger.warn('compaction-progress: cannot read %s: %s', server.progressUrl, describeFailure(failure, server.apiKeyEnv))
    },
  })
  let empty = false
  const reconcile = (): void => {
    servers.clear()
    for (const server of config.servers.get()) servers.set(server.provider, configured(ctx, server))
    watcher.reconcile(server => servers.get(server.provider))
    if (servers.size === 0 && !empty) {
      ctx.logger.info('compaction-progress: no servers are configured, so no compaction progress is read; add one under servers')
    }
    empty = servers.size === 0
  }
  ctx.effect(() => {
    reconcile()
    return () => { watcher.dispose() }
  }, 'compaction-progress: server readings')
  ctx.on('loader/volatile-update', reconcile)
  ctx.on('llm/stream', (options, next) => {
    if (options.purpose !== 'compaction' || options.sessionId === undefined) return next()
    const server = servers.get(options.provider)
    return server === undefined ? next() : watcher.watch(options.sessionId, server, next)
  })
  ctx.on('llm-pi-ai/request-headers', (request, headers, next) => {
    if (request.purpose === 'compaction' && request.sessionId !== undefined && servers.has(request.provider)) {
      const id = watcher.sendRequestId(request.sessionId)
      if (id !== undefined) headers.set(REQUEST_ID_HEADER, id)
    }
    return next()
  })
  ctx.connection.fetch.register({
    path: COMPACTION_PROGRESS_PATH,
    methods: ['GET'],
    requestBody: 'buffered',
    fetch: (request) => {
      const session = new URL(request.url).searchParams.get('session')
      if (session === null || session === '') {
        return Promise.resolve(json(400, { error: 'compaction-progress: the session query parameter is required' }))
      }
      const body: CompactionProgressResponse = { pollIntervalMs: config.pollIntervalMs.get(), progress: watcher.progress(session) }
      return Promise.resolve(json(200, body))
    },
  })
}

/**
 * Prepare one configured server for readings.
 * @param ctx - Host context whose credential store holds the API key.
 * @param server - the server as configured.
 * @returns the server with its normalized URL and, when it names a credential, the reader of its API key.
 */
function configured(ctx: Context, server: ProgressServerConfig): ConfiguredServer {
  const ref = server.apiKeyEnv === undefined ? undefined : credentialRef(server.apiKeyEnv)
  return {
    provider: server.provider,
    progressUrl: new URL(server.progressUrl).href,
    apiKeyEnv: server.apiKeyEnv,
    ...ref === undefined ? {} : {
      apiKey: async (): Promise<ApiKeyResult> => {
        const raw = await resolveCredentialRef(ctx, ref).catch((error: unknown) => {
          ctx.logger.warn('compaction-progress: could not read %s from the credential store: %s', ref, error)
          return undefined
        })
        const key = raw === undefined ? undefined : normalizeApiKey(raw)
        return key?.ok === true ? { ok: true, value: key.value } : { ok: false }
      },
    },
  }
}

function json(status: number, body: object): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  })
}
