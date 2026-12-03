/**
 * One reading of a model server's `GET /progress` (the DeepSeek-V4.1 CPU server's progress endpoint): fetch it
 * with the server's API key, validate the JSON, and find the slot that holds the summary request.
 */

import { z } from 'zod'
import type { Branded } from '@deepseek-ai/dsh-brand'
import { assertNever } from '@deepseek-ai/dsh-util-values'
import type { ProgressFailure, ServerReading } from './types.ts'

/** Header that carries a summary request's id to the model server, which reports it as `request_id` per slot. */
export const REQUEST_ID_HEADER = 'x-request-id'

/** Opaque id of one summary request: 36 characters from `[0-9a-f-]`, within the server's 1–64 `[A-Za-z0-9_-]`. */
export type RequestId = Branded<'CompactionProgressRequestId'>

/** One running summary request, as a reading needs it. */
export interface SummaryRequest {
  /** Host time the request was sent. */
  readonly sentAt: number
  /** The id the request carried in `X-Request-Id`, or null when no header carried it. */
  readonly requestId: RequestId | null
}

/** A model server that answers `GET /progress`, and the provider whose requests it serves. */
export interface ProgressServer {
  /** Provider route of the requests this server serves. */
  readonly provider: string
  /** URL of the server's `GET /progress`. */
  readonly progressUrl: string
  /** API key for the `Authorization: Bearer` header, resolved per reading and never rejecting; absent sends no header. */
  readonly apiKey?: () => Promise<ApiKeyResult>
}

/** A resolved API key, or why none can be sent. */
export type ApiKeyResult = { readonly ok: true; readonly value: string } | { readonly ok: false }

/** What a reading needs besides the server. */
export interface ReadOptions {
  /** HTTP carrier. */
  readonly fetch: (input: string, init: RequestInit) => Promise<Response>
  /** Budget for one answer, body included. */
  readonly timeoutMs: number
}

const count = z.number().int().nonnegative()
const rate = z.number().nonnegative().nullable()

const slotSchema = z.object({
  state: z.enum(['idle', 'reading', 'writing']),
  started_ms: z.number().int().nullable(),
  /** Absent from servers that predate request ids; null for an idle slot or a request without the header. */
  request_id: z.string().nullable().optional(),
  prompt: z.object({
    total_tokens: count.nullable(),
    cached_tokens: count.nullable(),
    processed_tokens: count.nullable(),
    tokens_per_second: rate,
    eta_ms: count.nullable(),
  }),
  output: z.object({
    tokens: count.nullable(),
    tokens_per_second: rate,
  }),
})

const progressSchema = z.object({
  now_ms: z.number().int(),
  queued_requests: count,
  slots: z.array(slotSchema),
})

/** Validated `GET /progress` answer; fields this plugin does not read are dropped. */
export type ProgressBody = z.infer<typeof progressSchema>

/**
 * Wall-clock milliseconds both clocks may lose to rounding: the server's `now_ms` and `started_ms` and the Host's
 * request times are each whole milliseconds.
 */
const ROUNDING_MS = 2

/**
 * Find the summary request in one answer. When the request carried its id and the server reports `request_id`, only
 * the busy slot with that id is the request's. Otherwise the slot is found by time: the request got its slot after it
 * was sent and the answer was made before it arrived, so its slot's age on the server clock is at most the request's
 * age on the Host clock; the oldest busy slot that fits is taken as the request's, even when another request took it.
 * @param body - validated answer.
 * @param elapsedMs - Host time from sending the summary request to receiving the answer.
 * @param requestId - the id the request carried, or null when it carried none.
 * @returns the request's slot state, `waiting` when no busy slot is the request's, or `invalid` when the slot lacks
 * its counts.
 */
export function readingOf(body: ProgressBody, elapsedMs: number, requestId: RequestId | null): ServerReading {
  const byId = requestId !== null && body.slots.some(candidate => candidate.request_id !== undefined)
  const slot = byId
    ? body.slots.find(candidate => candidate.state !== 'idle' && candidate.request_id === requestId)
    : slotByTime(body, elapsedMs)
  if (slot === undefined) return { state: 'waiting', queuedRequests: body.queued_requests }
  const { prompt, output } = slot
  if (slot.state === 'writing') {
    return output.tokens === null
      ? { state: 'unavailable', failure: { reason: 'invalid' } }
      : { state: 'writing', tokens: output.tokens, tokensPerSecond: output.tokens_per_second }
  }
  if (prompt.total_tokens === null || prompt.cached_tokens === null || prompt.processed_tokens === null) {
    return { state: 'unavailable', failure: { reason: 'invalid' } }
  }
  return {
    state: 'reading',
    doneTokens: Math.min(prompt.total_tokens, prompt.cached_tokens + prompt.processed_tokens),
    totalTokens: prompt.total_tokens,
    tokensPerSecond: prompt.tokens_per_second,
    etaMs: prompt.eta_ms,
  }
}

function slotByTime(body: ProgressBody, elapsedMs: number): ProgressBody['slots'][number] | undefined {
  let slot: ProgressBody['slots'][number] | undefined
  let slotAge = -1
  for (const candidate of body.slots) {
    if (candidate.state === 'idle' || candidate.started_ms === null) continue
    const age = body.now_ms - candidate.started_ms
    if (age <= elapsedMs + ROUNDING_MS && age > slotAge) {
      slot = candidate
      slotAge = age
    }
  }
  return slot
}

/** Status the server answers every endpoint with while it loads its model. */
const LOADING_STATUS = 503

/**
 * Read where the summary request is. HTTP 503 becomes a `loading` reading, every failure an `unavailable` reading;
 * nothing is thrown.
 * @param options - HTTP carrier and answer budget.
 * @param server - the server to read.
 * @param request - when the summary request was sent and the id it carried.
 * @param now - Host clock.
 * @param signal - aborts the reading when the summary request ends.
 * @returns the reading.
 */
export async function readProgress(
  options: ReadOptions,
  server: ProgressServer,
  request: SummaryRequest,
  now: () => number,
  signal: AbortSignal,
): Promise<ServerReading> {
  const headers: Record<string, string> = { accept: 'application/json' }
  if (server.apiKey !== undefined) {
    const key = await server.apiKey()
    if (!key.ok) return unavailable({ reason: 'credential' })
    headers.authorization = `Bearer ${key.value}`
  }
  const timeout = AbortSignal.timeout(options.timeoutMs)
  let body: unknown
  try {
    const response = await options.fetch(server.progressUrl, { headers, signal: AbortSignal.any([signal, timeout]) })
    if (!response.ok) {
      await response.body?.cancel()
      return response.status === LOADING_STATUS ? { state: 'loading' } : unavailable({ reason: 'http', status: response.status })
    }
    body = await response.json()
  } catch (error: unknown) {
    if (timeout.aborted) return unavailable({ reason: 'timeout' })
    return unavailable({ reason: error instanceof SyntaxError ? 'invalid' : 'network' })
  }
  const parsed = progressSchema.safeParse(body)
  return parsed.success ? readingOf(parsed.data, now() - request.sentAt, request.requestId) : unavailable({ reason: 'invalid' })
}

function unavailable(failure: ProgressFailure): ServerReading {
  return { state: 'unavailable', failure }
}

/**
 * Describe a failed reading for the Host log.
 * @param failure - why the reading failed.
 * @param apiKeyEnv - the server's credential reference, named by a `credential` failure.
 * @returns one English clause.
 */
export function describeFailure(failure: ProgressFailure, apiKeyEnv: string | undefined): string {
  switch (failure.reason) {
    case 'http': return `the server answered HTTP ${failure.status}`
    case 'timeout': return 'the server did not answer within requestTimeoutMs'
    case 'network': return 'the server could not be reached'
    case 'invalid': return 'the answer is not the JSON of GET /progress'
    case 'credential': return `${apiKeyEnv ?? 'apiKeyEnv'} holds no usable API key`
    /* v8 ignore next -- ProgressFailure.reason is a closed union */
    default: return assertNever(failure, 'ProgressFailure.reason')
  }
}
