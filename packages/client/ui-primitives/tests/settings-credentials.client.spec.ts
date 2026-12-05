/** Credential state of a settings page: which reads reach the Host, and which answers publish. */

import { describe, expect, it, vi } from 'vitest'
import { SettingsCredentials, type SettingsCredentialRemote } from '../src/client/index.ts'

type DescribeAnswer = Awaited<ReturnType<SettingsCredentialRemote['describe']>>

function remote(configured: (ref: string) => boolean = () => false) {
  const describe = vi.fn<SettingsCredentialRemote['describe']>(refs => Promise.resolve({
    ok: true, value: Object.fromEntries(refs.map(ref => [ref, { configured: configured(ref) }])),
  }))
  const set = vi.fn<SettingsCredentialRemote['set']>(() => Promise.resolve({ ok: true }))
  return { describe, set, face: { describe, set } satisfies SettingsCredentialRemote }
}

describe('SettingsCredentials', () => {
  it('reads each observed reference once and publishes what changed', async () => {
    const host = remote(ref => ref === 'A_KEY')
    const credentials = new SettingsCredentials(host.face)
    const listener = vi.fn()
    credentials.subscribe(listener)
    credentials.observe(['A_KEY', 'B_KEY', 'A_KEY'])
    credentials.observe(['A_KEY'])
    await vi.waitFor(() => { expect(credentials.configured('B_KEY')).toBe(false) })
    expect(credentials.configured('A_KEY')).toBe(true)
    expect(host.describe).toHaveBeenCalledTimes(1)
    expect(host.describe).toHaveBeenCalledWith(['A_KEY', 'B_KEY'])
    expect(listener).toHaveBeenCalledTimes(1)
    credentials.observe(['A_KEY', 'B_KEY'])
    expect(host.describe).toHaveBeenCalledTimes(1)
    credentials.refresh('A_KEY')
    await vi.waitFor(() => { expect(host.describe).toHaveBeenCalledTimes(2) })
    await Promise.resolve()
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('reads at most 64 references per request', async () => {
    const host = remote()
    const credentials = new SettingsCredentials(host.face)
    const refs = Array.from({ length: 70 }, (_unused, index) => `REF_${String(index)}`)
    credentials.observe(refs)
    await vi.waitFor(() => { expect(credentials.configured('REF_69')).toBe(false) })
    expect(host.describe.mock.calls.map(([batch]) => batch.length)).toEqual([64, 6])
  })

  it('leaves a refused read unknown so a later observation asks again', async () => {
    const host = remote()
    host.describe.mockResolvedValueOnce({ ok: false })
    const credentials = new SettingsCredentials(host.face)
    credentials.observe(['A_KEY'])
    await vi.waitFor(() => { expect(host.describe).toHaveBeenCalledTimes(1) })
    await Promise.resolve()
    expect(credentials.configured('A_KEY')).toBeUndefined()
    credentials.observe(['A_KEY'])
    await vi.waitFor(() => { expect(credentials.configured('A_KEY')).toBe(false) })
  })

  it('writes a value, then reports what the Host reads back', async () => {
    let stored = false
    const host = remote(() => stored)
    host.set.mockImplementation(() => {
      stored = true
      return Promise.resolve({ ok: true })
    })
    const credentials = new SettingsCredentials(host.face)
    expect(await credentials.write('A_KEY', 'secret')).toBe(true)
    expect(host.set).toHaveBeenCalledWith('A_KEY', 'secret')
    expect(credentials.configured('A_KEY')).toBe(true)
    host.set.mockResolvedValueOnce({ ok: false })
    expect(await credentials.write('B_KEY', 'secret')).toBe(false)
    expect(host.describe).toHaveBeenCalledTimes(1)
  })

  it('publishes only the latest read of a reference and refreshes only references it shows', async () => {
    const answers: ((answer: DescribeAnswer) => void)[] = []
    const host = remote()
    host.describe.mockImplementation(() => new Promise((resolve) => { answers.push(resolve) }))
    const credentials = new SettingsCredentials(host.face)
    credentials.refresh('UNSEEN')
    expect(host.describe).not.toHaveBeenCalled()
    credentials.observe(['A_KEY'])
    credentials.refresh('A_KEY')
    expect(answers).toHaveLength(2)
    answers[1]?.({ ok: true, value: { A_KEY: { configured: true } } })
    await vi.waitFor(() => { expect(credentials.configured('A_KEY')).toBe(true) })
    answers[0]?.({ ok: true, value: { A_KEY: { configured: false } } })
    await Promise.resolve()
    await Promise.resolve()
    expect(credentials.configured('A_KEY')).toBe(true)
  })

  it('drops answers that arrive after disposal', async () => {
    let answer: ((value: DescribeAnswer) => void) | undefined
    const host = remote()
    host.describe.mockImplementation(() => new Promise((resolve) => { answer = resolve }))
    const credentials = new SettingsCredentials(host.face)
    const listener = vi.fn()
    credentials.subscribe(listener)
    const written = credentials.write('A_KEY', 'secret')
    await vi.waitFor(() => { expect(answer).toBeDefined() })
    credentials.dispose()
    answer?.({ ok: true, value: { A_KEY: { configured: true } } })
    expect(await written).toBe(false)
    expect(credentials.configured('A_KEY')).toBeUndefined()
    expect(listener).not.toHaveBeenCalled()
  })

  it('stops notifying a listener once it unsubscribes', async () => {
    const host = remote(() => true)
    const credentials = new SettingsCredentials(host.face)
    const listener = vi.fn()
    credentials.subscribe(listener)()
    credentials.observe(['A_KEY'])
    await vi.waitFor(() => { expect(credentials.configured('A_KEY')).toBe(true) })
    expect(listener).not.toHaveBeenCalled()
  })
})
