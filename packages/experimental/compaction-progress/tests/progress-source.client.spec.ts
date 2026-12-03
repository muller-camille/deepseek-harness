import { afterEach, describe, expect, it, vi } from 'vitest'
import { ProgressSource, type ProgressFetch } from '../src/client/progress-source.ts'
import type { CompactionProgress, CompactionProgressResponse } from '../src/types.ts'

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const progress = (readAt: number, tokens: number): CompactionProgress => ({
  sentAt: 1_000, readAt, reading: { state: 'writing', tokens, tokensPerSecond: null },
})

function bench(replies: (CompactionProgressResponse | Error | number)[]) {
  vi.useFakeTimers({ now: 10_000 })
  const fetcher = vi.fn<ProgressFetch>(async () => {
    const reply = replies.shift() ?? { pollIntervalMs: 2_000, progress: null }
    if (reply instanceof Error) throw reply
    return typeof reply === 'number' ? new Response('', { status: reply }) : Response.json(reply)
  })
  return { fetcher, source: new ProgressSource('session one', fetcher) }
}

describe('ProgressSource', () => {
  it('reads the route only while subscribed, at the Host poll interval, sharing one reader', async () => {
    const b = bench([
      { pollIntervalMs: 2_000, progress: progress(5_000, 10) },
      { pollIntervalMs: 2_000, progress: progress(5_000, 10) },
      { pollIntervalMs: 3_000, progress: progress(7_000, 20) },
    ])
    expect(b.source.getSnapshot()).toBeNull()
    expect(b.fetcher).not.toHaveBeenCalled()
    const first = vi.fn()
    const second = vi.fn()
    const stopFirst = b.source.subscribe(first)
    const stopSecond = b.source.subscribe(second)
    await vi.advanceTimersByTimeAsync(0)
    expect(b.fetcher).toHaveBeenCalledTimes(1)
    expect(b.fetcher.mock.calls[0]?.[0]).toBe('api/compaction.progress?session=session%20one')
    expect(b.fetcher.mock.calls[0]?.[1]).toMatchObject({ cache: 'no-store' })
    expect(b.source.getSnapshot()).toEqual(progress(5_000, 10))
    expect(first).toHaveBeenCalledTimes(1)
    expect(second).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(2_000)
    expect(b.fetcher).toHaveBeenCalledTimes(2)
    expect(first).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(2_000)
    expect(b.source.getSnapshot()).toEqual(progress(7_000, 20))
    expect(first).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(2_999)
    expect(b.fetcher).toHaveBeenCalledTimes(3)

    stopFirst()
    await vi.advanceTimersByTimeAsync(1)
    expect(b.fetcher).toHaveBeenCalledTimes(4)
    expect(b.source.getSnapshot()).toBeNull()
    stopSecond()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(b.fetcher).toHaveBeenCalledTimes(4)
  })

  it('shows nothing after an unanswered read and retries', async () => {
    const debug = vi.spyOn(console, 'debug').mockImplementation(() => undefined)
    const b = bench([{ pollIntervalMs: 1_000, progress: progress(5_000, 10) }, new TypeError('offline'), 500])
    const listener = vi.fn()
    const stop = b.source.subscribe(listener)
    await vi.advanceTimersByTimeAsync(0)
    expect(b.source.getSnapshot()).toEqual(progress(5_000, 10))
    await vi.advanceTimersByTimeAsync(1_000)
    expect(b.source.getSnapshot()).toBeNull()
    expect(debug).toHaveBeenCalledWith('compaction-progress: progress request failed', new TypeError('offline'))
    await vi.advanceTimersByTimeAsync(1_000)
    expect(b.fetcher).toHaveBeenCalledTimes(3)
    expect(b.source.getSnapshot()).toBeNull()
    expect(listener).toHaveBeenCalledTimes(2)
    stop()
  })

  it('paces reads before the Host has answered', async () => {
    vi.spyOn(console, 'debug').mockImplementation(() => undefined)
    const b = bench([new TypeError('offline')])
    const stop = b.source.subscribe(vi.fn())
    await vi.advanceTimersByTimeAsync(4_999)
    expect(b.fetcher).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(b.fetcher).toHaveBeenCalledTimes(2)
    stop()
  })

  it('drops a read that settles after the last subscriber left, and restarts on a new subscription', async () => {
    const b = bench([])
    let settle!: (response: Response) => void
    b.fetcher.mockImplementationOnce(() => new Promise((resolve) => { settle = resolve }))
    const listener = vi.fn()
    b.source.subscribe(listener)()
    settle(Response.json({ pollIntervalMs: 1_000, progress: progress(5_000, 1) }))
    await vi.advanceTimersByTimeAsync(5_000)
    expect(listener).not.toHaveBeenCalled()
    expect(b.source.getSnapshot()).toBeNull()

    b.fetcher.mockImplementationOnce((_input, init) => new Promise((_resolve, reject) => {
      init.signal?.addEventListener('abort', () => { reject(new DOMException('aborted', 'AbortError')) })
    }))
    const stop = b.source.subscribe(listener)
    expect(b.fetcher).toHaveBeenCalledTimes(2)
    b.source.dispose()
    await vi.advanceTimersByTimeAsync(5_000)
    expect(b.fetcher).toHaveBeenCalledTimes(2)
    stop()
    b.source.subscribe(listener)
    expect(b.fetcher).toHaveBeenCalledTimes(3)
    b.source.dispose()
  })
})
