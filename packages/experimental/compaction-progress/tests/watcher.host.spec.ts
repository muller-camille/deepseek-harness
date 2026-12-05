import { afterEach, describe, expect, it, vi } from 'vitest'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { RequestId, SummaryRequest } from '../src/server.ts'
import type { ProgressFailure, ServerReading } from '../src/types.ts'
import { ProgressWatcher } from '../src/watcher.ts'

afterEach(() => { vi.useRealTimers() })

const writing = (tokens: number): ServerReading => ({ state: 'writing', tokens, tokensPerSecond: null })
const failed = (failure: ProgressFailure): ServerReading => ({ state: 'unavailable', failure })

/** A stream that stays open until the test ends it. */
function openStream() {
  let end!: () => void
  const ended = new Promise<void>((resolve) => { end = resolve })
  async function* stream(): AsyncIterable<string> {
    yield 'first'
    await ended
    yield 'last'
  }
  return { stream, end }
}

function bench(readings: ServerReading[] = [], pollIntervalMs = () => 1_000) {
  vi.useFakeTimers({ now: 10_000 })
  const read = vi.fn(async (_server: string, _request: SummaryRequest, _signal: AbortSignal) => readings.shift() ?? writing(0))
  const onFailure = vi.fn()
  let ids = 0
  const requestId = () => brandString<RequestId>(`id-${String(++ids)}`)
  const watcher = new ProgressWatcher<string>({ pollIntervalMs, now: Date.now, requestId, read, onFailure })
  return { watcher, read, onFailure }
}

async function drain<T>(iterator: AsyncIterator<T>): Promise<T[]> {
  const values: T[] = []
  for (let next = await iterator.next(); next.done !== true; next = await iterator.next()) values.push(next.value)
  return values
}

describe('ProgressWatcher', () => {
  it('reads the server every interval while the request streams and forgets it when the stream ends', async () => {
    const b = bench([writing(5), writing(9)])
    const { stream, end } = openStream()
    const iterator = b.watcher.watch('s1', 'server-a', stream)[Symbol.asyncIterator]()
    expect(await iterator.next()).toEqual({ done: false, value: 'first' })
    expect(b.read).not.toHaveBeenCalled()
    expect(b.watcher.progress('s1')).toBeNull()

    await vi.advanceTimersByTimeAsync(1_000)
    expect(b.read).toHaveBeenCalledTimes(1)
    expect(b.read.mock.calls[0]?.slice(0, 2)).toEqual(['server-a', { sentAt: 10_000, requestId: null }])
    expect(b.watcher.progress('s1')).toEqual({ sentAt: 10_000, readAt: 11_000, reading: writing(5) })
    await vi.advanceTimersByTimeAsync(1_000)
    expect(b.watcher.progress('s1')).toEqual({ sentAt: 10_000, readAt: 12_000, reading: writing(9) })

    const signal = b.read.mock.calls[0]![2]
    end()
    expect(await drain(iterator)).toEqual(['last'])
    expect(signal.aborted).toBe(true)
    expect(b.watcher.progress('s1')).toBeNull()
    await vi.advanceTimersByTimeAsync(5_000)
    expect(b.read).toHaveBeenCalledTimes(2)
  })

  it('gives each running request its own id and reads by it once a header carried it', async () => {
    const b = bench()
    expect(b.watcher.sendRequestId('s1')).toBeUndefined()
    const first = openStream()
    const firstIterator = b.watcher.watch('s1', 'server-a', first.stream)[Symbol.asyncIterator]()
    await firstIterator.next()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(b.read.mock.calls[0]?.[1]).toEqual({ sentAt: 10_000, requestId: null })
    expect(b.watcher.sendRequestId('s1')).toBe('id-1')
    await vi.advanceTimersByTimeAsync(1_000)
    expect(b.read.mock.calls[1]?.[1]).toEqual({ sentAt: 10_000, requestId: 'id-1' })
    first.end()
    await drain(firstIterator)
    expect(b.watcher.sendRequestId('s1')).toBeUndefined()

    const second = openStream()
    const secondIterator = b.watcher.watch('s1', 'server-a', second.stream)[Symbol.asyncIterator]()
    await secondIterator.next()
    expect(b.watcher.sendRequestId('s1')).toBe('id-2')
    second.end()
    await drain(secondIterator)
  })

  it('discards a reading that completes after its request ended', async () => {
    const b = bench()
    let settle!: (reading: ServerReading) => void
    b.read.mockImplementationOnce(() => new Promise((resolve) => { settle = resolve }))
    const { stream, end } = openStream()
    const iterator = b.watcher.watch('s1', 'server-a', stream)[Symbol.asyncIterator]()
    await iterator.next()
    await vi.advanceTimersByTimeAsync(1_000)
    end()
    await drain(iterator)
    settle(writing(3))
    await vi.advanceTimersByTimeAsync(5_000)
    expect(b.watcher.progress('s1')).toBeNull()
    expect(b.read).toHaveBeenCalledTimes(1)
  })

  it('lets a later request of the same Session replace the earlier one', async () => {
    const b = bench([writing(1), writing(2)])
    const first = openStream()
    const second = openStream()
    const firstIterator = b.watcher.watch('s1', 'server-a', first.stream)[Symbol.asyncIterator]()
    await firstIterator.next()
    await vi.advanceTimersByTimeAsync(500)
    const secondIterator = b.watcher.watch('s1', 'server-b', second.stream)[Symbol.asyncIterator]()
    await secondIterator.next()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(b.read.mock.calls.map(call => call.slice(0, 2))).toEqual([['server-b', { sentAt: 10_500, requestId: null }]])
    first.end()
    await drain(firstIterator)
    expect(b.watcher.progress('s1')).toMatchObject({ sentAt: 10_500, reading: writing(1) })
    second.end()
    await drain(secondIterator)
    expect(b.watcher.progress('s1')).toBeNull()
  })

  it('reports each change of failure once, and a loading server as no failure', async () => {
    const network = { reason: 'network' } as const
    const http500 = { reason: 'http', status: 500 } as const
    const http502 = { reason: 'http', status: 502 } as const
    const timeout = { reason: 'timeout' } as const
    const b = bench([
      failed(network), failed(network), failed(http500), failed(http500), failed(http502), failed(timeout),
      writing(1), failed(timeout), { state: 'loading' }, { state: 'loading' }, failed(timeout),
    ])
    const { stream, end } = openStream()
    const iterator = b.watcher.watch('s1', 'server-a', stream)[Symbol.asyncIterator]()
    await iterator.next()
    await vi.advanceTimersByTimeAsync(11_000)
    expect(b.onFailure.mock.calls).toEqual([
      ['server-a', network], ['server-a', http500], ['server-a', http502], ['server-a', timeout], ['server-a', timeout],
      ['server-a', timeout],
    ])
    end()
    await drain(iterator)
  })

  it('reads the poll interval before each wait', async () => {
    let interval = 1_000
    const b = bench([], () => interval)
    const { stream, end } = openStream()
    const iterator = b.watcher.watch('s1', 'server-a', stream)[Symbol.asyncIterator]()
    await iterator.next()
    await vi.advanceTimersByTimeAsync(1_000)
    interval = 3_000
    await vi.advanceTimersByTimeAsync(1_000)
    expect(b.read).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(2_000)
    expect(b.read).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(b.read).toHaveBeenCalledTimes(3)
    end()
    await drain(iterator)
  })

  it('moves a running request to its server\'s current configuration, and stops reading one whose server is gone', async () => {
    const b = bench([failed({ reason: 'network' }), failed({ reason: 'network' })])
    const kept = openStream()
    const dropped = openStream()
    const keptIterator = b.watcher.watch('s1', 'server-a', kept.stream)[Symbol.asyncIterator]()
    const droppedIterator = b.watcher.watch('s2', 'server-b', dropped.stream)[Symbol.asyncIterator]()
    await keptIterator.next()
    await droppedIterator.next()
    let settle!: (reading: ServerReading) => void
    b.read.mockImplementationOnce(() => new Promise((resolve) => { settle = resolve }))
    await vi.advanceTimersByTimeAsync(1_000)
    expect(b.watcher.progress('s2')).toEqual({ sentAt: 10_000, readAt: 11_000, reading: failed({ reason: 'network' }) })
    const droppedSignal = b.read.mock.calls[1]![2]

    b.watcher.reconcile(server => server === 'server-a' ? 'server-a2' : undefined)
    expect(droppedSignal.aborted).toBe(true)
    expect(b.watcher.progress('s2')).toBeNull()
    expect(b.watcher.sendRequestId('s2')).toBeUndefined()
    settle(failed({ reason: 'timeout' }))
    await vi.advanceTimersByTimeAsync(0)
    expect(b.onFailure.mock.calls).toEqual([['server-b', { reason: 'network' }], ['server-a', { reason: 'timeout' }]])
    await vi.advanceTimersByTimeAsync(1_000)
    expect(b.read.mock.calls.map(call => call[0])).toEqual(['server-a', 'server-b', 'server-a2'])
    expect(b.watcher.progress('s1')).toEqual({ sentAt: 10_000, readAt: 12_000, reading: failed({ reason: 'network' }) })

    dropped.end()
    expect(await drain(droppedIterator)).toEqual(['last'])
    kept.end()
    expect(await drain(keptIterator)).toEqual(['last'])
    expect(b.watcher.progress('s1')).toBeNull()
  })

  it('stops reading every server when disposed while the streams continue', async () => {
    const b = bench()
    const { stream, end } = openStream()
    const iterator = b.watcher.watch('s1', 'server-a', stream)[Symbol.asyncIterator]()
    await iterator.next()
    b.watcher.dispose()
    await vi.advanceTimersByTimeAsync(5_000)
    expect(b.read).not.toHaveBeenCalled()
    expect(b.watcher.progress('s1')).toBeNull()
    end()
    expect(await drain(iterator)).toEqual(['last'])
  })
})
