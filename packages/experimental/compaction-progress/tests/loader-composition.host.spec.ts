import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { request as httpRequest } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import Include from '@deepseek-ai/cordis-plugin-include'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import { brandString } from '@deepseek-ai/dsh-brand'
import * as Connection from '@deepseek-ai/dsh-client-connection'
import * as CompactionProgress from '@deepseek-ai/dsh-compaction-progress'
import WebServer from '@deepseek-ai/dsh-host-webserver'
import { createLaunchEnvironmentSnapshot, DSH_LAUNCH_ENVIRONMENT_KEY } from '@deepseek-ai/dsh-launch-environment'
import LlmRuntime from '@deepseek-ai/dsh-llm'
import type { GenerateOptions, StreamChunk } from '@deepseek-ai/dsh-llm'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { CompactionProgressResponse } from '../src/types.ts'
import { fakeProgressServer, progressBody, type FakeProgressServer } from './progress-fixture.ts'

interface Reply { readonly status: number; readonly headers: Record<string, string | string[] | undefined>; readonly body: string }

const CHUNKS: readonly StreamChunk[] = [
  { type: 'block-start', index: 0, blockType: 'text' },
  { type: 'text-delta', index: 0, text: 'Summary.' },
  { type: 'finish', reason: { kind: 'stop' } },
]

function get(origin: string, path: string, headers: Record<string, string> = {}): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const target = new URL(origin)
    const request = httpRequest({ host: target.hostname, port: target.port, path, headers }, (response) => {
      const chunks: Buffer[] = []
      response.on('data', (chunk: Buffer) => { chunks.push(chunk) })
      response.once('end', () => { resolve({ status: response.statusCode ?? 0, headers: response.headers, body: Buffer.concat(chunks).toString('utf8') }) })
    })
    request.once('error', reject)
    request.end()
  })
}

async function* gated(gate: Promise<void>): AsyncIterable<StreamChunk> {
  await gate
  yield* CHUNKS
}

interface BootOptions {
  readonly servers: readonly { provider: string; server: FakeProgressServer; apiKeyEnv?: string }[]
  readonly environment?: Record<string, string>
  readonly credentials?: object
  readonly mounted?: boolean
}

async function boot(options: BootOptions) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'dsh-compaction-progress-')))
  onTestFinished(() => rm(root, { recursive: true, force: true }))
  const configPath = join(root, 'cordis.yml')
  await writeFile(configPath, [
    "- name: '@deepseek-ai/dsh-host-webserver'",
    '  config: { host: 127.0.0.1, port: 0 }',
    "- name: '@deepseek-ai/dsh-client-connection'",
    "- name: '@deepseek-ai/dsh-llm'",
    ...options.mounted === false ? [] : [
      '- id: compaction-progress',
      "  name: '@deepseek-ai/dsh-compaction-progress'",
      '  config:',
      '    pollIntervalMs: 500',
      '    requestTimeoutMs: 1000',
      '    servers:',
      ...options.servers.flatMap(entry => [
        `      - provider: ${entry.provider}`,
        `        progressUrl: ${JSON.stringify(entry.server.url)}`,
        ...entry.apiKeyEnv === undefined ? [] : [`        apiKeyEnv: ${entry.apiKeyEnv}`],
      ]),
    ],
    '',
  ].join('\n'))
  const context = new Context()
  onTestFinished(() => context.fiber.dispose())
  context.provide(DSH_LAUNCH_ENVIRONMENT_KEY, createLaunchEnvironmentSnapshot([{ source: 'process', values: options.environment ?? {} }]))
  if (options.credentials !== undefined) context.provide('credentials', options.credentials as never)
  context.baseUrl = pathToFileURL(root).href + '/'
  await context.plugin(Loader)
  context.loader.builtins.include = Include
  const modules = new Map<string, unknown>([
    ['@deepseek-ai/dsh-host-webserver', WebServer],
    ['@deepseek-ai/dsh-client-connection', Connection],
    ['@deepseek-ai/dsh-llm', LlmRuntime],
    ['@deepseek-ai/dsh-compaction-progress', CompactionProgress],
  ])
  context.loader.internal = {
    version: 'v2',
    async import(specifier: string) {
      if (!modules.has(specifier)) throw new Error(`unexpected Loader import: ${specifier}`)
      return modules.get(specifier)
    },
  } as never
  await context.loader.create({ name: 'cordis:include', config: { path: pathToFileURL(configPath).href } })
  await context.loader.await()
  const connection = context.get('connection')!
  connection.authentication.register({
    authenticate: (request) => {
      const owner = request.headers instanceof Headers ? request.headers.get('x-owner') : request.headers['x-owner']
      return owner === 'yes' ? connection.browserPeer : undefined
    },
  })
  const origin = context.get('webServer')!.getOrigin()
  // The test listener stands in for the pi-ai provider adapter: each request prepares its headers through the
  // adapter's waterfall when its stream starts, then streams the chunks the test hands it.
  let upstream: AsyncIterable<StreamChunk> = gated(Promise.resolve())
  const requestIds: (string | null)[] = []
  async function* adapter(options: GenerateOptions, chunks: AsyncIterable<StreamChunk>): AsyncIterable<StreamChunk> {
    const request = Object.freeze({
      provider: options.provider,
      model: options.model,
      baseURL: 'http://127.0.0.1:1/v1',
      ...options.sessionId === undefined ? {} : { sessionId: options.sessionId },
      ...options.purpose === undefined ? {} : { purpose: options.purpose },
    })
    const headers = new Headers()
    requestIds.push(context.waterfall('llm-pi-ai/request-headers', request, headers, () => headers).get('x-request-id'))
    yield* chunks
  }
  context.on('llm/stream', options => adapter(options, upstream))
  return {
    context,
    /** The `X-Request-Id` each model request carried, in order; null for none. */
    requestIds,
    owner: (query: string) => get(origin, `/api/compaction.progress${query}`, { 'x-owner': 'yes' }),
    anonymous: () => get(origin, '/api/compaction.progress?session=s1'),
    progress: async (sessionId: string): Promise<CompactionProgressResponse> => {
      const reply = await get(origin, `/api/compaction.progress?session=${sessionId}`, { 'x-owner': 'yes' })
      expect(reply.status).toBe(200)
      expect(reply.headers['content-type']).toBe('application/json; charset=utf-8')
      expect(reply.headers['cache-control']).toBe('no-store')
      return JSON.parse(reply.body) as CompactionProgressResponse
    },
    /** Start a request whose chunks wait for the returned release. */
    start: (target: { provider: string; sessionId?: string; purpose?: 'compaction' }) => {
      let release!: () => void
      upstream = gated(new Promise((resolve) => { release = resolve }))
      const iterator = context.llm.stream({
        provider: target.provider,
        model: 'deepseek-v4.1',
        messages: [],
        ...target.sessionId === undefined ? {} : { sessionId: brandString<SessionId>(target.sessionId) },
        ...target.purpose === undefined ? {} : { purpose: target.purpose },
      })[Symbol.asyncIterator]()
      const first = iterator.next()
      return {
        finish: async (): Promise<StreamChunk[]> => {
          release()
          const chunks = [(await first).value as StreamChunk]
          for (let next = await iterator.next(); next.done !== true; next = await iterator.next()) chunks.push(next.value)
          return chunks
        },
      }
    },
  }
}

const settle = { timeout: 5_000, interval: 50 }

describe('compaction-progress real Loader composition', () => {
  it('serves the model server progress of each running compaction to the owner only', async () => {
    const [local, open, unset, illegal] = await Promise.all([
      fakeProgressServer(), fakeProgressServer(), fakeProgressServer(), fakeProgressServer(),
    ])
    const b = await boot({
      servers: [
        { provider: 'local', server: local, apiKeyEnv: 'LOCAL_MODEL_API_KEY' },
        { provider: 'open', server: open },
        { provider: 'unset', server: unset, apiKeyEnv: 'UNSET_API_KEY' },
        { provider: 'illegal', server: illegal, apiKeyEnv: 'ILLEGAL_API_KEY' },
      ],
      environment: { LOCAL_MODEL_API_KEY: 'secret-key', ILLEGAL_API_KEY: 'two words' },
    })
    expect((await b.anonymous()).status).not.toBe(200)
    const missing = await b.owner('')
    expect(missing.status).toBe(400)
    expect(JSON.parse(missing.body)).toEqual({ error: 'compaction-progress: the session query parameter is required' })
    expect((await b.owner('?session=')).status).toBe(400)
    expect(await b.progress('s1')).toEqual({ pollIntervalMs: 500, progress: null })

    local.reply(200, progressBody(Date.now(), [{ state: 'reading', ageMs: 100, total: 118_000, cached: 1_000, processed: 60_000, promptRate: 390, etaMs: 146_000 }]))
    open.reply(503, 'loading model')
    const s1 = b.start({ provider: 'local', sessionId: 's1', purpose: 'compaction' })
    const s2 = b.start({ provider: 'open', sessionId: 's2', purpose: 'compaction' })
    const s3 = b.start({ provider: 'unset', sessionId: 's3', purpose: 'compaction' })
    const s4 = b.start({ provider: 'illegal', sessionId: 's4', purpose: 'compaction' })
    await vi.waitFor(async () => {
      expect((await b.progress('s1')).progress?.reading).toEqual({ state: 'reading', doneTokens: 61_000, totalTokens: 118_000, tokensPerSecond: 390, etaMs: 146_000 })
    }, settle)
    expect(local.requests[0]?.authorization).toBe('Bearer secret-key')
    const reading = (await b.progress('s1')).progress!
    expect(reading.readAt - reading.sentAt).toBeGreaterThanOrEqual(500)

    local.reply(200, progressBody(Date.now(), [{ state: 'writing', ageMs: 100, tokens: 1_200, outputRate: 6.5 }]))
    await vi.waitFor(async () => {
      expect((await b.progress('s1')).progress?.reading).toEqual({ state: 'writing', tokens: 1_200, tokensPerSecond: 6.5 })
    }, settle)
    await vi.waitFor(async () => {
      expect((await b.progress('s2')).progress?.reading).toEqual({ state: 'loading' })
      expect((await b.progress('s3')).progress?.reading).toEqual({ state: 'unavailable', failure: { reason: 'credential' } })
      expect((await b.progress('s4')).progress?.reading).toEqual({ state: 'unavailable', failure: { reason: 'credential' } })
    }, settle)
    expect(open.requests[0]?.authorization).toBeUndefined()
    expect(unset.requests).toEqual([])
    expect(illegal.requests).toEqual([])

    for (const request of [s1, s2, s3, s4]) expect(await request.finish()).toEqual(CHUNKS)
    expect(await b.progress('s1')).toEqual({ pollIntervalMs: 500, progress: null })

    const passed = [
      b.start({ provider: 'other', sessionId: 's5', purpose: 'compaction' }),
      b.start({ provider: 'local', sessionId: 's6' }),
      b.start({ provider: 'local', purpose: 'compaction' }),
    ]
    for (const request of passed) expect(await request.finish()).toEqual(CHUNKS)
    for (const id of b.requestIds.slice(0, 4)) expect(id).toMatch(/^[0-9a-f-]{36}$/u)
    expect(new Set(b.requestIds.slice(0, 4)).size).toBe(4)
    expect(b.requestIds.slice(4)).toEqual([null, null, null])
  })

  it('finds the summary request by the id its model request carried', async () => {
    const local = await fakeProgressServer()
    const b = await boot({ servers: [{ provider: 'local', server: local }] })
    const request = b.start({ provider: 'local', sessionId: 's1', purpose: 'compaction' })
    await vi.waitFor(() => { expect(b.requestIds).toHaveLength(1) }, settle)
    // By time the reading slot fits first; only its id tells the writing slot is the summary request's.
    local.reply(200, progressBody(Date.now(), [
      { state: 'reading', ageMs: 100, processed: 700, requestId: 'another-request' },
      { state: 'writing', ageMs: 100, tokens: 12, requestId: b.requestIds[0]! },
      { state: 'idle', requestId: null },
    ]))
    await vi.waitFor(async () => {
      expect((await b.progress('s1')).progress?.reading).toEqual({ state: 'writing', tokens: 12, tokensPerSecond: null })
    }, settle)
    expect(local.requests[0]?.['x-request-id']).toBeUndefined()
    expect(await request.finish()).toEqual(CHUNKS)
  })

  it('reports a credential store that cannot be read as a missing key', async () => {
    const local = await fakeProgressServer()
    const resolve = vi.fn(async () => { throw new Error('credential store locked') })
    const b = await boot({ servers: [{ provider: 'local', server: local, apiKeyEnv: 'LOCAL_MODEL_API_KEY' }], credentials: { resolve } })
    const request = b.start({ provider: 'local', sessionId: 's1', purpose: 'compaction' })
    await vi.waitFor(async () => {
      expect((await b.progress('s1')).progress?.reading).toEqual({ state: 'unavailable', failure: { reason: 'credential' } })
    }, settle)
    expect(resolve).toHaveBeenCalledWith('LOCAL_MODEL_API_KEY')
    expect(local.requests).toEqual([])
    expect(await request.finish()).toEqual(CHUNKS)
  })

  it('follows settings changes without a reload, and refuses a provider listed twice', async () => {
    const [local, moved] = await Promise.all([fakeProgressServer(), fakeProgressServer()])
    const b = await boot({ servers: [{ provider: 'local', server: local }] })
    const entry = [...b.context.loader.entries()].find(candidate => candidate.options.name === '@deepseek-ai/dsh-compaction-progress')
    if (entry === undefined) throw new Error('expected the compaction-progress entry')
    local.reply(200, progressBody(Date.now(), [{ state: 'writing', ageMs: 100, tokens: 5 }]))
    moved.reply(200, progressBody(Date.now(), [{ state: 'writing', ageMs: 100, tokens: 7 }]))
    const request = b.start({ provider: 'local', sessionId: 's1', purpose: 'compaction' })
    await vi.waitFor(async () => {
      expect((await b.progress('s1')).progress?.reading).toEqual({ state: 'writing', tokens: 5, tokensPerSecond: null })
    }, settle)

    // The request keeps its watch across the change, so its next reading comes from the moved server.
    const server = (url: string) => ({ provider: 'local', progressUrl: url })
    await entry.update({ config: { pollIntervalMs: 600, servers: [server(moved.url)] } })
    await vi.waitFor(async () => {
      expect((await b.progress('s1')).progress?.reading).toEqual({ state: 'writing', tokens: 7, tokensPerSecond: null })
    }, settle)
    expect((await b.progress('s1')).pollIntervalMs).toBe(600)
    await entry.update({ config: { pollIntervalMs: 700, servers: [server(local.url), server(moved.url)] } })
    expect((await b.progress('s1')).pollIntervalMs).toBe(600)

    await entry.update({ config: { pollIntervalMs: 600, servers: [] } })
    expect(await b.progress('s1')).toEqual({ pollIntervalMs: 600, progress: null })
    await new Promise((resolve) => { setTimeout(resolve, 700) })
    const readings = moved.requests.length
    await new Promise((resolve) => { setTimeout(resolve, 700) })
    expect(moved.requests).toHaveLength(readings)
    expect(await request.finish()).toEqual(CHUNKS)
    expect(await b.start({ provider: 'local', sessionId: 's2', purpose: 'compaction' }).finish()).toEqual(CHUNKS)
    expect(b.requestIds).toEqual([expect.stringMatching(/^[0-9a-f-]{36}$/u), null])
  })

  it('removes the route and stops reading when the plugin is disposed', async () => {
    const local = await fakeProgressServer()
    const b = await boot({ servers: [], mounted: false })
    expect((await b.owner('?session=s1')).status).not.toBe(200)
    const fiber = b.context.plugin(CompactionProgress, { servers: [{ provider: 'local', progressUrl: local.url }], pollIntervalMs: 500 })
    await fiber.await()
    expect((await b.owner('?session=s1')).status).toBe(200)
    const request = b.start({ provider: 'local', sessionId: 's1', purpose: 'compaction' })
    await fiber.dispose()
    expect((await b.owner('?session=s1')).status).not.toBe(200)
    await new Promise((resolve) => { setTimeout(resolve, 700) })
    expect(local.requests).toEqual([])
    expect(await request.finish()).toEqual(CHUNKS)
  })
})
