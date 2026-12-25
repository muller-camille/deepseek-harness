import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { defineDomain, domainTable } from '@deepseek-ai/dsh-storage-domain'
import { EMAIL_NOTIFICATIONS_DOMAIN, SubscriptionRegistry } from '../src/store.ts'
import { mountStorage, rootContext, temporaryDirectory } from './harness.ts'

const SID = brandString<SessionId>('session-watched')
const OLD = brandString<SessionId>('session-released')

/** The domain as the released version 0.5.0-alpha.1 declared it. */
const RELEASED_DOMAIN = defineDomain({
  name: 'email_notifications',
  version: 1,
  tables: { subscriptions: domainTable<SessionId, { since: string }>(z.object({ since: z.iso.datetime({ precision: 3 }) }).strict()) },
})

describe('subscription registry', () => {
  it('switches conversations on and off durably, keeping the first switch-on instant when the recipients change', async () => {
    const root = await temporaryDirectory('dsh-email-store-')
    const ctx = rootContext()
    await mountStorage(ctx, root)
    const first = await ctx.storageDomain.open(EMAIL_NOTIFICATIONS_DOMAIN)
    let clock = Date.UTC(2026, 11, 24)
    const registry = new SubscriptionRegistry(first.table('subscriptions'), () => new Date(clock))
    expect(registry.get(SID)).toBeUndefined()
    await registry.subscribe(SID, ['owner@example.test'])
    clock += 60_000
    await registry.subscribe(SID, ['team@example.test', 'owner@example.test'])
    expect(registry.get(SID)).toEqual({ since: '2026-12-24T00:00:00.000Z', recipients: ['team@example.test', 'owner@example.test'] })
    // Switching on without a list uses the default recipients from then on.
    await registry.subscribe(SID, undefined)
    expect(registry.get(SID)).toEqual({ since: '2026-12-24T00:00:00.000Z' })
    await registry.subscribe(SID, ['owner@example.test'])
    await first.close()

    const reopened = await ctx.storageDomain.open(EMAIL_NOTIFICATIONS_DOMAIN)
    const again = new SubscriptionRegistry(reopened.table('subscriptions'))
    expect(again.get(SID)?.recipients).toEqual(['owner@example.test'])
    await again.unsubscribe(SID)
    await again.unsubscribe(SID)
    expect(again.get(SID)).toBeUndefined()
    await reopened.close()
  })

  it('loads the records the released version wrote, which use the default recipients', async () => {
    const root = await temporaryDirectory('dsh-email-store-')
    const ctx = rootContext()
    await mountStorage(ctx, root)
    const released = await ctx.storageDomain.open(RELEASED_DOMAIN)
    await released.table('subscriptions').put(OLD, { since: '2026-12-01T08:00:00.000Z' })
    await released.close()

    const current = await ctx.storageDomain.open(EMAIL_NOTIFICATIONS_DOMAIN)
    const registry = new SubscriptionRegistry(current.table('subscriptions'))
    expect(registry.get(OLD)).toEqual({ since: '2026-12-01T08:00:00.000Z' })
    await registry.subscribe(OLD, ['owner@example.test'])
    expect(registry.get(OLD)).toEqual({ since: '2026-12-01T08:00:00.000Z', recipients: ['owner@example.test'] })
    await current.close()
  })

  it('refuses a stored record whose recipients are not addresses', async () => {
    const root = await temporaryDirectory('dsh-email-store-')
    const ctx = rootContext()
    await mountStorage(ctx, root)
    const record = z.object({ since: z.string(), recipients: z.array(z.string()) })
    const loose = defineDomain({
      name: 'email_notifications',
      version: 2,
      tables: { subscriptions: domainTable<SessionId, z.infer<typeof record>>(record) },
    })
    const writer = await ctx.storageDomain.open(loose)
    await writer.table('subscriptions').put(SID, { since: '2026-12-01T08:00:00.000Z', recipients: ['not an address'] })
    await writer.close()
    await expect(ctx.storageDomain.open(EMAIL_NOTIFICATIONS_DOMAIN)).rejects.toMatchObject({ code: 'invalid-record' })
  })
})
