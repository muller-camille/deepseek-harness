import { describe, expect, it, vi } from 'vitest'
import { brandString } from '@deepseek-ai/dsh-brand'
import {
  describeFailure, readingOf, readProgress, type ProgressBody, type ProgressServer, type RequestId,
} from '../src/server.ts'
import { progressBody, type SlotFixture } from './progress-fixture.ts'

const NOW = 1_800_000_000_000

function body(slots: readonly SlotFixture[], queued = 0): ProgressBody {
  return progressBody(NOW, slots, queued) as ProgressBody
}

describe('readingOf', () => {
  it('waits while no busy slot took the request after it was sent', () => {
    expect(readingOf(body([{ state: 'idle' }], 2), 5_000, null)).toEqual({ state: 'waiting', queuedRequests: 2 })
    expect(readingOf(body([{ state: 'reading', ageMs: 9_000 }]), 5_000, null)).toEqual({ state: 'waiting', queuedRequests: 0 })
    expect(readingOf(body([{ state: 'reading', ageMs: null }]), 5_000, null)).toEqual({ state: 'waiting', queuedRequests: 0 })
  })

  it('allows the two clocks two milliseconds of rounding', () => {
    expect(readingOf(body([{ state: 'writing', ageMs: 5_002 }]), 5_000, null)).toMatchObject({ state: 'writing' })
    expect(readingOf(body([{ state: 'writing', ageMs: 5_003 }]), 5_000, null)).toMatchObject({ state: 'waiting' })
  })

  it('reports the reading slot with the cached tokens counted as read', () => {
    expect(readingOf(body([{ state: 'reading', ageMs: 4_000, total: 118_000, cached: 1_000, processed: 60_000, promptRate: 390.5, etaMs: 146_000 }]), 5_000, null))
      .toEqual({ state: 'reading', doneTokens: 61_000, totalTokens: 118_000, tokensPerSecond: 390.5, etaMs: 146_000 })
    expect(readingOf(body([{ state: 'reading', total: 0, cached: 0, processed: 0 }]), 5_000, null))
      .toEqual({ state: 'reading', doneTokens: 0, totalTokens: 0, tokensPerSecond: null, etaMs: null })
    expect(readingOf(body([{ state: 'reading', total: 100, cached: 80, processed: 40 }]), 5_000, null)).toMatchObject({ doneTokens: 100 })
  })

  it('picks the oldest busy slot that started after the request was sent', () => {
    const answer = body([
      { state: 'writing', ageMs: 60_000, tokens: 5 },
      { state: 'reading', ageMs: 1_000, processed: 1 },
      { state: 'writing', ageMs: 4_000, tokens: 1_200, outputRate: 6.2 },
    ])
    expect(readingOf(answer, 5_000, null)).toEqual({ state: 'writing', tokens: 1_200, tokensPerSecond: 6.2 })
  })

  it('matches the slot by request id once the request carried one and the server reports ids', () => {
    const own = brandString<RequestId>('own-id')
    const earlier = { state: 'reading', ageMs: 1_000, processed: 700, requestId: 'other-id' } as const
    expect(readingOf(body([earlier, { state: 'writing', ageMs: 9_000, tokens: 3, requestId: 'own-id' }]), 5_000, own))
      .toEqual({ state: 'writing', tokens: 3, tokensPerSecond: null })
    expect(readingOf(body([earlier, { state: 'idle', requestId: null }], 2), 5_000, own)).toEqual({ state: 'waiting', queuedRequests: 2 })
    expect(readingOf(body([{ state: 'idle', requestId: 'own-id' }]), 5_000, own)).toEqual({ state: 'waiting', queuedRequests: 0 })
  })

  it('matches by time when the request carried no id or the server reports none', () => {
    const own = brandString<RequestId>('own-id')
    const later = { state: 'reading', ageMs: 1_000, processed: 700 } as const
    expect(readingOf(body([{ ...later, requestId: 'other-id' }]), 5_000, null)).toMatchObject({ state: 'reading', doneTokens: 900 })
    expect(readingOf(body([later]), 5_000, own)).toMatchObject({ state: 'reading', doneTokens: 900 })
  })

  it('reports an answer whose slot lacks its counts as invalid', () => {
    expect(readingOf(body([{ state: 'writing', tokens: null }]), 5_000, null)).toEqual({ state: 'unavailable', failure: { reason: 'invalid' } })
    for (const missing of [{ total: null }, { cached: null }, { processed: null }]) {
      expect(readingOf(body([{ state: 'reading', ...missing }]), 5_000, null)).toEqual({ state: 'unavailable', failure: { reason: 'invalid' } })
    }
  })
})

describe('readProgress', () => {
  const sentAt = NOW - 5_000
  const request = { sentAt, requestId: null }
  const now = () => NOW
  const keyed: ProgressServer = {
    provider: 'local', progressUrl: 'http://127.0.0.1:8080/progress', apiKey: async () => ({ ok: true, value: 'secret' }),
  }

  it('sends the API key and finds the request in the answer', async () => {
    const fetch = vi.fn(async (_url: string, _init: RequestInit) => Response.json(progressBody(NOW, [{ state: 'reading', ageMs: 4_000 }])))
    const reading = await readProgress({ fetch, timeoutMs: 1_000 }, keyed, request, now, new AbortController().signal)
    expect(reading).toEqual({ state: 'reading', doneTokens: 500, totalTokens: 1_000, tokensPerSecond: null, etaMs: null })
    expect(fetch).toHaveBeenCalledWith('http://127.0.0.1:8080/progress', expect.objectContaining({
      headers: { accept: 'application/json', authorization: 'Bearer secret' },
    }))
  })

  it('sends no Authorization header to a server without an API key', async () => {
    const fetch = vi.fn(async (_url: string, _init: RequestInit) => Response.json(progressBody(NOW, [])))
    const open: ProgressServer = { provider: 'local', progressUrl: keyed.progressUrl }
    expect(await readProgress({ fetch, timeoutMs: 1_000 }, open, request, now, new AbortController().signal))
      .toEqual({ state: 'waiting', queuedRequests: 0 })
    expect(fetch.mock.calls[0]?.[1].headers).toEqual({ accept: 'application/json' })
  })

  it('reads nothing when the API key is unusable', async () => {
    const fetch = vi.fn(async () => Response.json({}))
    const unset: ProgressServer = { ...keyed, apiKey: async () => ({ ok: false }) }
    expect(await readProgress({ fetch, timeoutMs: 1_000 }, unset, request, now, new AbortController().signal))
      .toEqual({ state: 'unavailable', failure: { reason: 'credential' } })
    expect(fetch).not.toHaveBeenCalled()
  })

  it('matches the slot by the id the request carried', async () => {
    const answer = progressBody(NOW, [
      { state: 'reading', ageMs: 1_000, processed: 700, requestId: 'other-id' },
      { state: 'writing', ageMs: 9_000, tokens: 12, requestId: 'own-id' },
    ])
    const carried = { sentAt, requestId: brandString<RequestId>('own-id') }
    const options = { fetch: async () => Response.json(answer), timeoutMs: 1_000 }
    expect(await readProgress(options, keyed, carried, now, new AbortController().signal))
      .toEqual({ state: 'writing', tokens: 12, tokensPerSecond: null })
  })

  it('reports a server that answers 503 while it loads its model as loading', async () => {
    let cancelled = false
    const body = new ReadableStream({ cancel: () => { cancelled = true } })
    const reading = await readProgress({ fetch: async () => new Response(body, { status: 503 }), timeoutMs: 1_000 }, keyed, request, now,
      new AbortController().signal)
    expect(reading).toEqual({ state: 'loading' })
    expect(cancelled).toBe(true)
  })

  it.each([
    ['an HTTP error with a body', async () => new Response('denied', { status: 401 }), { reason: 'http', status: 401 }],
    ['an HTTP error without a body', async () => new Response(null, { status: 502 }), { reason: 'http', status: 502 }],
    ['an unreachable server', async () => { throw new TypeError('fetch failed') }, { reason: 'network' }],
    ['an answer that is not JSON', async () => new Response('<html>'), { reason: 'invalid' }],
    ['JSON that is not a progress answer', async () => Response.json({ now_ms: NOW, slots: 'none' }), { reason: 'invalid' }],
  ] as const)('reports %s', async (_name, reply, failure) => {
    const reading = await readProgress({ fetch: reply, timeoutMs: 1_000 }, keyed, request, now, new AbortController().signal)
    expect(reading).toEqual({ state: 'unavailable', failure })
  })

  it('gives up on an answer that does not arrive within the budget', async () => {
    const fetch = (_url: string, init: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init.signal?.addEventListener('abort', () => { reject(new Error('aborted', { cause: init.signal?.reason })) })
    })
    expect(await readProgress({ fetch, timeoutMs: 20 }, keyed, request, now, new AbortController().signal))
      .toEqual({ state: 'unavailable', failure: { reason: 'timeout' } })
  })
})

describe('describeFailure', () => {
  it('names each failure for the Host log', () => {
    expect(describeFailure({ reason: 'http', status: 401 }, undefined)).toBe('the server answered HTTP 401')
    expect(describeFailure({ reason: 'timeout' }, undefined)).toBe('the server did not answer within requestTimeoutMs')
    expect(describeFailure({ reason: 'network' }, undefined)).toBe('the server could not be reached')
    expect(describeFailure({ reason: 'invalid' }, undefined)).toBe('the answer is not the JSON of GET /progress')
    expect(describeFailure({ reason: 'credential' }, 'LOCAL_MODEL_API_KEY')).toBe('LOCAL_MODEL_API_KEY holds no usable API key')
    expect(describeFailure({ reason: 'credential' }, undefined)).toBe('apiKeyEnv holds no usable API key')
  })
})
