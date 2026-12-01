/**
 * Browser controller for the share dialog: creates or returns one link, lists every link, copies a link, and stops
 * sharing. One dialog shows at a time; a newer share request replaces the pending one.
 * @module
 */

import { createSnapshotStore, type SnapshotStore } from '@deepseek-ai/dsh-client-store'
import { writeClipboard } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { SHARE_CREATE_ROUTE, SHARE_LIST_ROUTE, SHARE_REVOKE_ROUTE } from '../routes.ts'
import type { ShareCreateRequest, ShareId, ShareListResponse, ShareView } from '../types.ts'

/** The link the dialog's link view shows. */
export type ShareLinkState =
  | { readonly status: 'creating'; readonly request: ShareCreateRequest }
  | { readonly status: 'ready'; readonly share: ShareView }
  | { readonly status: 'failed'; readonly request: ShareCreateRequest }
  | { readonly status: 'revoked'; readonly share: ShareView }

/** The dialog's list view. */
export type ShareListState =
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly shares: readonly ShareView[] }
  | { readonly status: 'failed' }

/** The dialog's open view: one link, or the list of every link. */
export type ShareDialogView =
  | { readonly kind: 'link'; readonly link: ShareLinkState }
  | { readonly kind: 'list'; readonly list: ShareListState }

/** Dialog state shared by the overlay. */
export interface ShareDialogState {
  /** The open view, or null while the dialog is closed. */
  readonly view: ShareDialogView | null
  /** The link most recently copied, for the transient "Copied" label. */
  readonly copied: ShareId | null
  /** The latest copy or stop-sharing failure, or null. */
  readonly failure: 'copy' | 'stop' | null
}

/** HTTP carrier for the share routes. */
type Fetch = (input: string | URL, init?: RequestInit) => Promise<Response>

const INITIAL: ShareDialogState = { view: null, copied: null, failure: null }

/** Owns the share dialog for one plugin instance. */
export class ShareLinksController {
  /** State source for the overlay. */
  readonly store: SnapshotStore<ShareDialogState> = createSnapshotStore(INITIAL)

  private pendingShare: AbortController | undefined
  private pendingList: AbortController | undefined
  private readonly operations = new Set<Promise<unknown>>()
  private disposed = false

  /**
   * @param fetcher - HTTP carrier; document-relative routes resolve against the page.
   * @param baseUrl - the Web application's base URL, against which a link's route resolves.
   * @param clipboard - clipboard text writer; false means the browser refused the write.
   */
  constructor(
    private readonly fetcher: Fetch = (input, init) => fetch(input, init),
    private readonly baseUrl: () => string = () => document.baseURI,
    private readonly clipboard: (text: string) => Promise<boolean> = writeClipboard,
  ) {}

  /**
   * The absolute link a viewer opens.
   * @param share - one listed link.
   * @returns the URL text.
   */
  linkOf(share: ShareView): string {
    return new URL(share.route, this.baseUrl()).href
  }

  /**
   * Open the dialog on the link to one conversation, file, or folder, creating it when none exists.
   * @param request - the target captured by the menu action.
   * @returns after the request settles.
   */
  share(request: ShareCreateRequest): Promise<void> {
    if (this.disposed) return Promise.resolve()
    this.abortPending()
    const abort = new AbortController()
    this.pendingShare = abort
    this.store.set({ ...INITIAL, view: { kind: 'link', link: { status: 'creating', request } } })
    return this.track(this.create(request, abort))
  }

  /**
   * Show every active link.
   * @returns after the listing settles.
   */
  showList(): Promise<void> {
    if (this.disposed) return Promise.resolve()
    this.abortPending()
    const abort = new AbortController()
    this.pendingList = abort
    this.patch(state => ({ ...state, view: { kind: 'list', list: { status: 'loading' } }, failure: null }))
    return this.track(this.load(abort))
  }

  /**
   * Copy a link to the clipboard.
   * @param share - the link to copy.
   * @returns after the clipboard write settles.
   */
  copy(share: ShareView): Promise<void> {
    return this.track((async () => {
      let written = false
      try {
        written = await this.clipboard(this.linkOf(share))
      } catch (error: unknown) {
        console.debug('share-links: clipboard write failed', error)
      }
      if (this.disposed) return
      this.patch(state => ({ ...state, copied: written ? share.id : null, failure: written ? null : 'copy' }))
    })())
  }

  /**
   * Stop sharing one link; its pages stop answering from the next request on.
   * @param share - the link to revoke.
   * @returns after the request settles.
   */
  stop(share: ShareView): Promise<void> {
    return this.track((async () => {
      let revoked = false
      try {
        const response = await this.fetcher(SHARE_REVOKE_ROUTE, {
          method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: share.id }),
        })
        revoked = response.ok
      } catch (error: unknown) {
        console.debug('share-links: revoke request failed', error)
      }
      if (this.disposed) return
      if (!revoked) {
        this.patch(state => ({ ...state, failure: 'stop' }))
        return
      }
      this.patch(state => ({ ...state, failure: null, view: withoutShare(state.view, share) }))
    })())
  }

  /** Close the dialog and abandon pending requests. */
  close(): void {
    this.abortPending()
    this.store.set(INITIAL)
  }

  /**
   * Abort pending requests and wait for every operation to settle.
   * @returns after all operations settle.
   */
  async dispose(): Promise<void> {
    this.disposed = true
    this.close()
    await Promise.allSettled(this.operations)
  }

  private abortPending(): void {
    this.pendingShare?.abort()
    this.pendingList?.abort()
  }

  private patch(next: (state: ShareDialogState) => ShareDialogState): void {
    this.store.set(next(this.store.getSnapshot()))
  }

  private track(operation: Promise<void>): Promise<void> {
    this.operations.add(operation)
    return operation.finally(() => { this.operations.delete(operation) })
  }

  private async create(request: ShareCreateRequest, abort: AbortController): Promise<void> {
    let share: ShareView | undefined
    try {
      const response = await this.fetcher(SHARE_CREATE_ROUTE, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(request), signal: abort.signal,
      })
      if (response.ok) share = await response.json() as ShareView
    } catch (error: unknown) {
      if (abort.signal.aborted) return
      console.debug('share-links: share request failed', error)
    }
    if (abort.signal.aborted) return
    this.patch(state => ({
      ...state, view: { kind: 'link', link: share === undefined ? { status: 'failed', request } : { status: 'ready', share } },
    }))
  }

  private async load(abort: AbortController): Promise<void> {
    let shares: readonly ShareView[] | undefined
    try {
      const response = await this.fetcher(SHARE_LIST_ROUTE, { signal: abort.signal })
      if (response.ok) shares = (await response.json() as ShareListResponse).shares
    } catch (error: unknown) {
      if (abort.signal.aborted) return
      console.debug('share-links: list request failed', error)
    }
    if (abort.signal.aborted) return
    this.patch(state => ({
      ...state, view: { kind: 'list', list: shares === undefined ? { status: 'failed' } : { status: 'ready', shares } },
    }))
  }
}

/** The view after a link stopped: a shown link reads as revoked, and the list drops it. */
function withoutShare(view: ShareDialogView | null, share: ShareView): ShareDialogView | null {
  if (view === null) return null
  if (view.kind === 'link') {
    return view.link.status === 'ready' && view.link.share.id === share.id ? { kind: 'link', link: { status: 'revoked', share } } : view
  }
  return view.list.status === 'ready'
    ? { kind: 'list', list: { status: 'ready', shares: view.list.shares.filter(item => item.id !== share.id) } }
    : view
}
