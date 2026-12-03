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
import Schema from '@deepseek-ai/schemastery'
import { brandString } from '@deepseek-ai/dsh-brand'
import { credentialRef, normalizeApiKey, resolveCredentialRef } from '@deepseek-ai/dsh-credentials'
import type {} from '@deepseek-ai/dsh-client-connection'
import type {} from '@deepseek-ai/dsh-compaction-basic'
import type {} from '@deepseek-ai/dsh-llm'
import type {} from '@deepseek-ai/dsh-llm-pi-ai'
import { COMPACTION_PROGRESS_PATH } from './routes.ts'
import {
  describeFailure, readProgress, REQUEST_ID_HEADER, type ApiKeyResult, type ProgressServer, type RequestId,
} from './server.ts'
import type { CompactionProgressResponse } from './types.ts'
import { ProgressWatcher } from './watcher.ts'

export type * from './types.ts'

/** Cordis identity of the compaction progress plugin. */
export const name = 'compaction-progress'

/** Services required before activation. */
export const inject = ['connection']

/** One model server that answers `GET /progress`. */
export interface ProgressServerConfig {
  /** Provider id, as configured for the model provider plugin, whose compaction requests this server serves. */
  provider: string
  /** HTTP(S) URL of the server's `GET /progress`, such as `http://127.0.0.1:8080/progress`. */
  progressUrl: string
  /** Credential reference holding the server's API key, sent as `Authorization: Bearer <key>`; omit when the server has none. */
  apiKeyEnv?: string
}

/** Which servers to read and how often. */
export interface Config {
  /** Servers to read, at most one per provider; at least one is required. */
  servers: ProgressServerConfig[]
  /** Time between readings of a server while a summary request runs, and before the first. */
  pollIntervalMs?: number
  /** Budget for one reading, the answer's body included. */
  requestTimeoutMs?: number
}

type ResolvedConfig = Required<Config>

/** A POSIX identifier, the grammar of a credential reference. */
const CREDENTIAL_REF = /^[A-Za-z_][A-Za-z0-9_]*$/u

/** Loader defaults and validation. */
export const Config: Schema<Config, ResolvedConfig> = Schema.object({
  servers: Schema.array(Schema.object({
    provider: Schema.string().pattern(/\S/u).required(),
    progressUrl: Schema.string().pattern(/^https?:\/\/[^\s/?#@]+(?:\/[^\s?#]*)?(?:\?[^\s#]*)?$/iu).required(),
    apiKeyEnv: Schema.string().role('credential-ref').pattern(CREDENTIAL_REF),
  })).required(),
  pollIntervalMs: Schema.natural().min(500).max(60_000).default(5_000),
  requestTimeoutMs: Schema.natural().min(100).max(60_000).default(5_000),
})

interface ConfiguredServer extends ProgressServer {
  readonly apiKeyEnv: string | undefined
}

/**
 * Validate the configuration, read servers during compaction summary requests, and register the progress route.
 * @param ctx - Host context carrying the Connection.
 * @param input - servers, poll interval, and reading budget.
 * @throws TypeError when no server is configured or two name the same provider.
 */
export function apply(ctx: Context, input: Config): void {
  const config = Config(input)
  if (config.servers.length === 0) throw new TypeError('compaction-progress: configure at least one server under servers')
  const servers = new Map<string, ConfiguredServer>()
  for (const server of config.servers) {
    if (servers.has(server.provider)) {
      throw new TypeError(`compaction-progress: servers lists provider "${server.provider}" more than once`)
    }
    const ref = server.apiKeyEnv === undefined ? undefined : credentialRef(server.apiKeyEnv)
    servers.set(server.provider, {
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
    })
  }
  const watcher = new ProgressWatcher<ConfiguredServer>({
    pollIntervalMs: config.pollIntervalMs,
    now: Date.now,
    requestId: () => brandString<RequestId>(randomUUID()),
    read: (server, request, signal) =>
      readProgress({ fetch: (url, init) => fetch(url, init), timeoutMs: config.requestTimeoutMs }, server, request, Date.now, signal),
    onFailure: (server, failure) => {
      ctx.logger.warn('compaction-progress: cannot read %s: %s', server.progressUrl, describeFailure(failure, server.apiKeyEnv))
    },
  })
  ctx.effect(() => () => { watcher.dispose() }, 'compaction-progress: server readings')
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
      const body: CompactionProgressResponse = { pollIntervalMs: config.pollIntervalMs, progress: watcher.progress(session) }
      return Promise.resolve(json(200, body))
    },
  })
}

function json(status: number, body: object): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  })
}
