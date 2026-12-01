/** Wire types shared by the share-links Host routes and the browser plugin. */

import type { Branded } from '@deepseek-ai/dsh-brand'
import type { SessionId } from '@deepseek-ai/dsh-session/types'

/** Unguessable share link identity; holding it grants read access to the shared item. */
export type ShareId = Branded<'ShareId'>

/** What a share link serves: a conversation, one file, or one folder tree. */
export type ShareTarget = 'session' | 'file' | 'folder'

/** One active share link as the owner's browser lists it. */
export interface ShareView {
  readonly id: ShareId
  readonly target: ShareTarget
  /** Conversation the link serves, or the conversation whose workspace the shared path was chosen from. */
  readonly sessionId: SessionId
  /** Host path of the shared file or folder; absent for a conversation. */
  readonly path?: string
  /** Name shown in the owner's list: the conversation title at creation, empty for an untitled one, or the file or folder name. */
  readonly label: string
  /** ISO 8601 creation instant. */
  readonly createdAt: string
  /** Document-relative link, `share/<id>/`, resolved against the Web application's base URL. */
  readonly route: string
}

/**
 * Request for the link to one conversation, file, or folder. A target that already has a link returns that link.
 * A relative `path` resolves against the conversation's workspace directory.
 */
export type ShareCreateRequest =
  | { readonly target: 'session'; readonly sessionId: SessionId }
  | { readonly target: 'path'; readonly sessionId: SessionId; readonly path: string }

/** Every active link, newest first. */
export interface ShareListResponse {
  readonly shares: readonly ShareView[]
}

/** Request revoking one link. */
export interface ShareRevokeRequest {
  readonly id: ShareId
}

/** Whether the revoked link existed. */
export interface ShareRevokeResponse {
  readonly revoked: boolean
}
