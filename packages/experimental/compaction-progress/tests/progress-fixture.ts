/** `GET /progress` answers in the DeepSeek-V4.1 CPU server's field names, and a fake server that serves them. */
import { createServer, type IncomingHttpHeaders } from 'node:http'
import type { AddressInfo } from 'node:net'
import { onTestFinished } from 'vitest'

/** One slot of an answer; counts default to a slot that has read part of a 1,000-token prompt. */
export interface SlotFixture {
  readonly state: 'idle' | 'reading' | 'writing'
  /** Milliseconds since the request entered the slot, on the server clock; null for an idle slot. */
  readonly ageMs?: number | null
  readonly total?: number | null
  readonly cached?: number | null
  readonly processed?: number | null
  readonly promptRate?: number | null
  readonly etaMs?: number | null
  readonly tokens?: number | null
  readonly outputRate?: number | null
  /** The slot's `request_id`; omitted, the answer comes from a server that predates request ids. */
  readonly requestId?: string | null
}

/**
 * Build an answer with every field the server sends.
 * @param nowMs - server wall clock.
 * @param slots - the slots.
 * @param queued - queued requests.
 * @returns the JSON value.
 */
export function progressBody(nowMs: number, slots: readonly SlotFixture[], queued = 0): object {
  return {
    now_ms: nowMs,
    n_ctx: 131_072,
    queued_requests: queued,
    slots: slots.map((slot, id) => {
      const busy = slot.state !== 'idle'
      const age = slot.ageMs === undefined ? (busy ? 1_000 : null) : slot.ageMs
      return {
        id,
        state: slot.state,
        started_ms: age === null ? null : nowMs - age,
        updated_ms: nowMs - 100,
        ...slot.requestId === undefined ? {} : { request_id: slot.requestId },
        prompt: {
          total_tokens: slot.total === undefined ? (busy ? 1_000 : null) : slot.total,
          cached_tokens: slot.cached === undefined ? (busy ? 200 : null) : slot.cached,
          processed_tokens: slot.processed === undefined ? (busy ? 300 : null) : slot.processed,
          tokens_per_second: slot.promptRate ?? null,
          eta_ms: slot.etaMs ?? null,
        },
        output: {
          first_token_ms: null,
          tokens: slot.tokens === undefined ? (busy ? (slot.state === 'writing' ? 40 : 0) : null) : slot.tokens,
          tokens_per_second: slot.outputRate ?? null,
        },
        last: { ended_ms: nowMs - 60_000, prompt_tokens: 10, cached_tokens: 0, reading_ms: 25, output_tokens: 3, stop: 'eos' },
      }
    }),
  }
}

/** A fake model server answering `GET /progress` with the reply the test sets. */
export interface FakeProgressServer {
  /** URL of its `GET /progress`. */
  readonly url: string
  /** Headers of every request, in order. */
  readonly requests: IncomingHttpHeaders[]
  /**
   * Set the next replies.
   * @param status - HTTP status.
   * @param body - JSON value, or raw text.
   */
  reply(status: number, body: object | string): void
}

/**
 * Start a fake model server on a free loopback port, closed when the test finishes.
 * @returns the server.
 */
export async function fakeProgressServer(): Promise<FakeProgressServer> {
  let status = 200
  let body: object | string = progressBody(Date.now(), [])
  const requests: IncomingHttpHeaders[] = []
  const server = createServer((request, response) => {
    requests.push(request.headers)
    response.writeHead(status, { 'content-type': 'application/json' })
    response.end(typeof body === 'string' ? body : JSON.stringify(body))
  })
  await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve) })
  onTestFinished(() => new Promise<void>((resolve) => {
    server.closeAllConnections()
    server.close(() => { resolve() })
  }))
  const { port } = server.address() as AddressInfo
  return {
    url: `http://127.0.0.1:${port}/progress`,
    requests,
    reply: (nextStatus, nextBody) => {
      status = nextStatus
      body = nextBody
    },
  }
}
