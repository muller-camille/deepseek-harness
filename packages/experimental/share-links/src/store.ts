/** Durable share link records and the registry that creates, finds, and revokes them. */

import { randomBytes } from 'node:crypto'
import { z } from 'zod'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { defineDomain, domainTable, type KvTable } from '@deepseek-ai/dsh-storage-domain'
import type { ShareId, ShareView } from './types.ts'

/** Characters of a share id: 24 random bytes in unpadded base64url. */
const SHARE_ID_PATTERN = /^[A-Za-z0-9_-]{32}$/u

const sessionIdSchema = z.string().min(1).transform(value => brandString<SessionId>(value))

const shareRecordSchema = z.discriminatedUnion('target', [
  z.object({
    target: z.literal('session'),
    sessionId: sessionIdSchema,
    label: z.string(),
    createdAt: z.iso.datetime({ precision: 3 }),
  }).strict(),
  z.object({
    target: z.enum(['file', 'folder']),
    sessionId: sessionIdSchema,
    path: z.string().min(1),
    label: z.string(),
    createdAt: z.iso.datetime({ precision: 3 }),
  }).strict(),
])

/** One stored link: a conversation, or a file or folder by its resolved Host path. */
export type ShareRecord = z.infer<typeof shareRecordSchema>

/** A stored conversation link. */
export type SessionShareRecord = Extract<ShareRecord, { target: 'session' }>

/** A stored file or folder link. */
export type PathShareRecord = Exclude<ShareRecord, SessionShareRecord>

/** Storage domain holding every active link, keyed by share id. */
export const SHARE_LINKS_DOMAIN = defineDomain({
  name: 'share_links',
  version: 1,
  tables: { links: domainTable<ShareId, ShareRecord>(shareRecordSchema) },
})

/**
 * Read a share id from a request path segment.
 * @param value - candidate id text, if any.
 * @returns the id, or undefined when the text is absent or cannot be a share id.
 */
export function parseShareId(value: string | undefined): ShareId | undefined {
  return value !== undefined && SHARE_ID_PATTERN.test(value) ? brandString<ShareId>(value) : undefined
}

/**
 * Project one record for the owner's browser.
 * @param id - the record's share id.
 * @param record - the stored record.
 * @returns the listed view, with the document-relative link.
 */
export function shareView(id: ShareId, record: ShareRecord): ShareView {
  return {
    id,
    target: record.target,
    sessionId: record.sessionId,
    ...record.target === 'session' ? {} : { path: record.path },
    label: record.label,
    createdAt: record.createdAt,
    route: `share/${id}/`,
  }
}

/** Link target before an id and creation instant are assigned. */
export type ShareTargetRecord =
  | { readonly target: 'session'; readonly sessionId: SessionId; readonly label: string }
  | { readonly target: 'file' | 'folder'; readonly sessionId: SessionId; readonly path: string; readonly label: string }

/** Active links over one open storage table; every write is durable before it resolves. */
export class ShareRegistry {
  /**
   * @param links - the open `links` table of {@link SHARE_LINKS_DOMAIN}.
   * @param now - clock for creation instants.
   */
  constructor(
    private readonly links: KvTable<ShareId, ShareRecord>,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /**
   * Find one active link.
   * @param id - share id from a request.
   * @returns the record, or undefined once revoked or never created.
   */
  get(id: ShareId): ShareRecord | undefined {
    return this.links.get(id)
  }

  /**
   * Every active link, newest first.
   * @returns the owner's listing.
   */
  list(): ShareView[] {
    return [...this.links.entries()]
      .sort(([, a], [, b]) => b.createdAt.localeCompare(a.createdAt))
      .map(([id, record]) => shareView(id, record))
  }

  /**
   * Return the existing link to a target, or create one with a new random id. A conversation matches by Session;
   * a file or folder matches by its resolved path.
   * @param target - the conversation, or the resolved file or folder.
   * @returns the link's view.
   */
  async ensure(target: ShareTargetRecord): Promise<ShareView> {
    for (const [id, record] of this.links.entries()) {
      if (sameTarget(record, target)) return shareView(id, record)
    }
    const id = brandString<ShareId>(randomBytes(24).toString('base64url'))
    const record: ShareRecord = { ...target, createdAt: this.now().toISOString() }
    await this.links.put(id, record)
    return shareView(id, record)
  }

  /**
   * Revoke one link; its pages answer 404 from the next request on.
   * @param id - the link to revoke.
   * @returns whether the link existed.
   */
  revoke(id: ShareId): Promise<boolean> {
    return this.links.delete(id)
  }
}

function sameTarget(record: ShareRecord, target: ShareTargetRecord): boolean {
  if (record.target === 'session' || target.target === 'session') {
    return record.target === target.target && record.sessionId === target.sessionId
  }
  return record.target === target.target && record.path === target.path
}
