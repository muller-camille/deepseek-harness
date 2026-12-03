// @vitest-environment jsdom

import { act, cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { bindSnapshotSelector, makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { describeReading, describeTimeLeft, ProgressText, type ProgressTextProps } from '../src/client/ProgressText.tsx'
import { en, zh } from '../src/client/locales.ts'
import type { CompactionProgress, ServerReading } from '../src/types.ts'

afterEach(() => { cleanup() })

const t = makeTranslate(en) as ProgressTextProps['t']
const grouped = (value: number) => new Intl.NumberFormat('en-US').format(value)

describe('describeReading', () => {
  it.each([
    [{ state: 'waiting', queuedRequests: 0 }, 'waiting for the model server'],
    [{ state: 'waiting', queuedRequests: 2 }, 'waiting for the model server, 2 queued'],
    [{ state: 'reading', doneTokens: 0, totalTokens: 0, tokensPerSecond: null, etaMs: null }, 'reading the conversation'],
    [{ state: 'reading', doneTokens: 61_000, totalTokens: 118_000, tokensPerSecond: 390, etaMs: null }, 'reading 61,000 / 118,000 tokens'],
    [{ state: 'reading', doneTokens: 61_000, totalTokens: 118_000, tokensPerSecond: 390, etaMs: 146_000 }, 'reading 61,000 / 118,000 tokens, ~2m left'],
    [{ state: 'writing', tokens: 1_200, tokensPerSecond: 6 }, 'writing 1,200 tokens'],
    [{ state: 'loading' }, 'the model server is loading the model'],
    [{ state: 'unavailable', failure: { reason: 'http', status: 401 } }, 'progress unavailable: HTTP 401'],
    [{ state: 'unavailable', failure: { reason: 'timeout' } }, 'progress unavailable: no answer in time'],
    [{ state: 'unavailable', failure: { reason: 'network' } }, 'progress unavailable: server unreachable'],
    [{ state: 'unavailable', failure: { reason: 'invalid' } }, 'progress unavailable: unexpected answer'],
    [{ state: 'unavailable', failure: { reason: 'credential' } }, 'progress unavailable: API key not set'],
  ] as const)('describes %j', (reading, text) => {
    expect(describeReading(reading, grouped, t)).toBe(text)
  })

  it('uses the active language copy', () => {
    const translate = makeTranslate(zh) as ProgressTextProps['t']
    const reading: ServerReading = { state: 'reading', doneTokens: 61_000, totalTokens: 118_000, tokensPerSecond: null, etaMs: 30_000 }
    expect(describeReading(reading, grouped, translate)).toBe('已读取 61,000 / 118,000 个 token，约剩 30 秒')
  })
})

describe('describeTimeLeft', () => {
  it.each([
    [0, '0s'], [400, '1s'], [59_000, '59s'], [59_001, '1m'], [89_000, '1m'], [90_000, '2m'],
    [3_569_000, '59m'], [3_570_000, '1h 0m'], [5_430_000, '1h 31m'],
  ])('rounds %i ms to %s', (ms, text) => {
    expect(describeTimeLeft(ms, t)).toBe(text)
  })
})

describe('ProgressText', () => {
  it('shows the reading of a request sent since the compaction started', () => {
    const store = createSnapshotStore<CompactionProgress | null>(null)
    const useCompactionProgress = bindSnapshotSelector(store)
    const view = render(<ProgressText {...{ startedAt: 1_000, useCompactionProgress, formatCount: grouped, t } as ProgressTextProps} />)
    expect(view.container.innerHTML).toBe('')

    act(() => { store.set({ sentAt: 900, readAt: 5_000, reading: { state: 'writing', tokens: 10, tokensPerSecond: null } }) })
    expect(view.container.innerHTML).toBe('')

    act(() => { store.set({ sentAt: 1_000, readAt: 6_000, reading: { state: 'writing', tokens: 1_200, tokensPerSecond: null } }) })
    const element = view.container.querySelector('[data-compaction-progress="writing"]')
    expect(element?.textContent).toBe('writing 1,200 tokens')
  })
})
