/** Durable per-conversation opt-in: which conversations email the result of each turn. */

import { z } from 'zod'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { defineDomain, domainTable, type KvTable } from '@deepseek-ai/dsh-storage-domain'

const subscriptionSchema = z.object({
  /** ISO 8601 instant result emails were switched on for the conversation. */
  since: z.iso.datetime({ precision: 3 }),
}).strict()

/** One conversation that emails its results. */
export type SubscriptionRecord = z.infer<typeof subscriptionSchema>

/** Storage domain holding every conversation switched on, keyed by Session id. */
export const EMAIL_NOTIFICATIONS_DOMAIN = defineDomain({
  name: 'email_notifications',
  version: 1,
  tables: { subscriptions: domainTable<SessionId, SubscriptionRecord>(subscriptionSchema) },
})

/** The conversations switched on, over one open storage table; every write is durable before it resolves. */
export class SubscriptionRegistry {
  /**
   * @param subscriptions - the open `subscriptions` table of {@link EMAIL_NOTIFICATIONS_DOMAIN}.
   * @param now - clock for the switch-on instants.
   */
  constructor(
    private readonly subscriptions: KvTable<SessionId, SubscriptionRecord>,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /**
   * Whether a conversation emails its results.
   * @param sessionId - the conversation.
   * @returns true while it is switched on.
   */
  has(sessionId: SessionId): boolean {
    return this.subscriptions.get(sessionId) !== undefined
  }

  /**
   * Switch result emails on or off for one conversation; switching on a conversation that is already on keeps its
   * record.
   * @param sessionId - the conversation.
   * @param subscribed - whether it should email its results.
   * @returns after the change is durable.
   */
  async set(sessionId: SessionId, subscribed: boolean): Promise<void> {
    if (!subscribed) {
      await this.subscriptions.delete(sessionId)
      return
    }
    if (this.has(sessionId)) return
    await this.subscriptions.put(sessionId, { since: this.now().toISOString() })
  }
}
