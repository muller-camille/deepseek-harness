import { Context } from '@deepseek-ai/cordis'
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { brandString } from '@deepseek-ai/dsh-brand'
import { SlotRegistry } from '@deepseek-ai/dsh-client-ui-renderer/client'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { apply, inject, ProgressSource } from '../src/client/index.ts'
import { ProgressText, type ProgressTextInjected } from '../src/client/ProgressText.tsx'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

async function bench() {
  vi.useFakeTimers()
  const fetcher = vi.fn(async (_input: string, _init?: RequestInit) => Response.json({ pollIntervalMs: 1_000, progress: null }))
  vi.stubGlobal('fetch', fetcher)
  const ctx = new Context()
  onTestFinished(() => ctx.fiber.dispose())
  await ctx.plugin(SlotRegistry).await()
  const slots = ctx.get('slots') as SlotRegistry
  slots.register({
    name: 'root',
    children: { 'conversation.chat.compaction.progress': { kind: 'list', scope: 'session', inline: true } },
  } as never, () => null)
  ctx.provide('locale', new LocaleRuntime(ctx))
  ctx.locale.setLocale('en')
  const fiber = ctx.plugin({ inject: [...inject], apply })
  await fiber.await()
  const entry = () => slots.entries('conversation.chat.compaction.progress').find(row => row.options.id === '@deepseek-ai/dsh-compaction-progress')
  const injected = (sessionId: SessionId): ProgressTextInjected => {
    const found = entry()
    if (found?.inject === undefined) throw new Error('the progress entry has no injection')
    return (found.inject as (sessionId: SessionId) => ProgressTextInjected & Record<string, unknown>)(sessionId)
  }
  return { ctx, fiber, fetcher, entry, injected }
}

describe('compaction-progress browser plugin', () => {
  it('adds one progress entry whose Sessions each share one progress source', async () => {
    const b = await bench()
    expect(inject).toEqual(['slots', 'locale'])
    expect(b.entry()?.component).toBe(ProgressText)
    const one = brandString<SessionId>('one')
    const two = brandString<SessionId>('two')
    const source = b.injected(one).hooks.compactionProgress
    expect(source).toBeInstanceOf(ProgressSource)
    expect(b.injected(one).hooks.compactionProgress).toBe(source)
    expect(b.injected(two).hooks.compactionProgress).not.toBe(source)

    const stop = source.subscribe(vi.fn())
    await vi.advanceTimersByTimeAsync(0)
    expect(b.fetcher).toHaveBeenCalledWith('api/compaction.progress?session=one', expect.objectContaining({ cache: 'no-store' }))
    await b.fiber.dispose()
    await vi.advanceTimersByTimeAsync(5_000)
    expect(b.fetcher).toHaveBeenCalledTimes(1)
    expect(b.entry()).toBeUndefined()
    stop()
  })

  it('groups counts and resolves copy in the active language', async () => {
    const b = await bench()
    const { formatCount } = b.injected(brandString<SessionId>('one'))
    expect(formatCount(61_000)).toBe('61,000')
    expect(b.ctx.locale.bind('compaction-progress')('progress.writing', { tokens: '9' })).toBe('writing 9 tokens')
    b.ctx.locale.setLocale('zh')
    expect(formatCount(61_000)).toBe('61,000')
    expect(b.ctx.locale.bind('compaction-progress')('progress.writing', { tokens: '9' })).toBe('已写入 9 个 token')
  })
})
