/** Durable per-conversation opt-in: which conversations email the result of each turn, and to whom. */

import { z } from 'zod'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { defineDomain, domainTable, type KvTable } from '@deepseek-ai/dsh-storage-domain'
import { ADDRESS_PATTERN } from './patterns.ts'

/** A non-empty list of mailbox addresses, as the recipients dialog and the subscribe route accept it. */
export const recipientsSchema = z.array(z.string().regex(ADDRESS_PATTERN)).min(1)

const subscriptionSchema = z.object({
  /** ISO 8601 instant result emails were switched on for the conversation. */
  since: z.iso.datetime({ precision: 3 }),
  /** The conversation's own recipients; absent in a record that uses the default recipients, as version 1 wrote. */
  recipients: recipientsSchema.optional(),
}).strict()

/** One conversation that emails its results. */
export type SubscriptionRecord = z.infer<typeof subscriptionSchema>

/**
 * Storage domain holding every conversation switched on, keyed by Session id. Version 2 added `recipients`; version 1
 * records, which carry only `since`, still load and use the default recipients.
 */
export const EMAIL_NOTIFICATIONS_DOMAIN = defineDomain({
  name: 'email_notifications',
  version: 2,
  compatibleVersions: [1],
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
   * Read one conversation's record.
   * @param sessionId - the conversation.
   * @returns the record while the conversation is switched on, else undefined.
   */
  get(sessionId: SessionId): SubscriptionRecord | undefined {
    return this.subscriptions.get(sessionId)
  }

  /**
   * Switch result emails on for one conversation, or replace its recipients while it is on; a conversation already on
   * keeps its switch-on instant.
   * @param sessionId - the conversation.
   * @param recipients - the conversation's own recipients, or undefined to use the default recipients.
   * @returns after the change is durable.
   */
  async subscribe(sessionId: SessionId, recipients: readonly string[] | undefined): Promise<void> {
    const since = this.get(sessionId)?.since ?? this.now().toISOString()
    await this.subscriptions.put(sessionId, { since, ...recipients === undefined ? {} : { recipients: [...recipients] } })
  }

  /**
   * Switch result emails off for one conversation.
   * @param sessionId - the conversation.
   * @returns after the change is durable.
   */
  async unsubscribe(sessionId: SessionId): Promise<void> {
    await this.subscriptions.delete(sessionId)
  }
}
