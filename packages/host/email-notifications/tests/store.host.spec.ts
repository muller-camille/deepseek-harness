import { describe, expect, it } from 'vitest'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { EMAIL_NOTIFICATIONS_DOMAIN, SubscriptionRegistry } from '../src/store.ts'
import { mountStorage, rootContext, temporaryDirectory } from './harness.ts'

const SID = brandString<SessionId>('session-watched')

describe('subscription registry', () => {
  it('switches conversations on and off durably, keeping the first switch-on instant', async () => {
    const root = await temporaryDirectory('dsh-email-store-')
    const ctx = rootContext()
    await mountStorage(ctx, root)
    const first = await ctx.storageDomain.open(EMAIL_NOTIFICATIONS_DOMAIN)
    let clock = Date.UTC(2026, 11, 24)
    const registry = new SubscriptionRegistry(first.table('subscriptions'), () => new Date(clock))
    expect(registry.has(SID)).toBe(false)
    await registry.set(SID, true)
    clock += 60_000
    await registry.set(SID, true)
    expect(first.table('subscriptions').get(SID)).toEqual({ since: '2026-12-24T00:00:00.000Z' })
    await first.close()

    const reopened = await ctx.storageDomain.open(EMAIL_NOTIFICATIONS_DOMAIN)
    const again = new SubscriptionRegistry(reopened.table('subscriptions'))
    expect(again.has(SID)).toBe(true)
    await again.set(SID, false)
    await again.set(SID, false)
    expect(again.has(SID)).toBe(false)
    await reopened.close()
  })
})
