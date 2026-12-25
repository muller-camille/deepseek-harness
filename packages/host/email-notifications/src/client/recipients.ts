/** The per-conversation recipients dialog: its request store, and the text form of an address list it edits. */

import { createSnapshotStore, type SnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { ADDRESS_PATTERN } from '../patterns.ts'

/** An address list read from text. */
export interface ParsedRecipients {
  /** Valid addresses in the order typed, each once. */
  readonly addresses: readonly string[]
  /** Entries that are not a mailbox address, in the order typed. */
  readonly invalid: readonly string[]
}

/**
 * Read an address list typed with commas, spaces, or new lines between the addresses.
 * @param text - the typed list.
 * @returns the valid addresses and the entries that are not addresses.
 */
export function parseRecipients(text: string): ParsedRecipients {
  const entries = text.split(/[\s,]+/u).filter(entry => entry !== '')
  return {
    addresses: [...new Set(entries.filter(entry => ADDRESS_PATTERN.test(entry)))],
    invalid: entries.filter(entry => !ADDRESS_PATTERN.test(entry)),
  }
}

/** One open recipients dialog. */
export interface RecipientsRequest {
  readonly sessionId: SessionId
  /** Whether the conversation already emails its results, so Save replaces its recipients. */
  readonly subscribed: boolean
  /** The addresses the dialog starts with: the conversation's recipients, else the default recipients. */
  readonly recipients: readonly string[]
}

/** Owns which conversation's recipients dialog is open; one shows at a time, and a newer request replaces it. */
export class RecipientsDialog {
  /** The open request, or null while the dialog is closed. */
  readonly store: SnapshotStore<RecipientsRequest | null> = createSnapshotStore<RecipientsRequest | null>(null)

  /**
   * Open the dialog for one conversation.
   * @param request - the conversation, whether it is switched on, and the addresses to start with.
   */
  open(request: RecipientsRequest): void { this.store.set(request) }

  /** Close the dialog without changing anything. */
  close(): void { this.store.set(null) }
}
