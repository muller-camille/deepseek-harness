/**
 * One Session's compaction progress in the browser. The source reads the Host route only while something
 * subscribes, once at the first subscription and then at the Host's poll interval, so every mounted copy of the
 * progress text shares one reader.
 */

import type { ObservableSnapshot } from '@deepseek-ai/dsh-client-store'
import { COMPACTION_PROGRESS_ROUTE } from '../routes.ts'
import type { CompactionProgress, CompactionProgressResponse } from '../types.ts'
import { pause } from '../pause.ts'

/**
 * Pace of reads while the Host has not answered yet: the route is served by the same Host as the page, so this only
 * paces retries while that Host is unreachable.
 */
const UNANSWERED_RETRY_MS = 5_000

/** HTTP carrier for the progress route. */
export type ProgressFetch = (input: string, init: RequestInit) => Promise<Response>

/** The latest progress of one Session's running summary request, read from the Host while subscribed. */
export class ProgressSource implements ObservableSnapshot<CompactionProgress | null> {
  private readonly listeners = new Set<() => void>()
  private snapshot: CompactionProgress | null = null
  private reader: AbortController | undefined
  /** The Host's poll interval from its latest answer; before one, unanswered reads retry at {@link UNANSWERED_RETRY_MS}. */
  private interval = UNANSWERED_RETRY_MS

  /**
   * @param sessionId - the Session whose progress is read.
   * @param fetcher - HTTP carrier; the route is document-relative.
   */
  constructor(private readonly sessionId: string, private readonly fetcher: ProgressFetch) {}

  /**
   * Read the latest progress.
   * @returns the progress, or null before the first answer, while none runs, or after an unanswered read.
   */
  getSnapshot(): CompactionProgress | null {
    return this.snapshot
  }

  /**
   * Subscribe to progress changes; the first subscriber starts reading the route and the last one stops it.
   * @param listener - change callback.
   * @returns unsubscribe function.
   */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    if (this.reader === undefined) {
      this.reader = new AbortController()
      void this.read(this.reader.signal)
    }
    return () => {
      this.listeners.delete(listener)
      if (this.listeners.size > 0) return
      this.reader?.abort()
      this.reader = undefined
    }
  }

  /** Stop reading; later subscriptions start again. */
  dispose(): void {
    this.reader?.abort()
    this.reader = undefined
  }

  private async read(signal: AbortSignal): Promise<void> {
    const route = `${COMPACTION_PROGRESS_ROUTE}?session=${encodeURIComponent(this.sessionId)}`
    while (!signal.aborted) {
      let body: CompactionProgressResponse | undefined
      try {
        const response = await this.fetcher(route, { signal, cache: 'no-store' })
        if (response.ok) body = await response.json() as CompactionProgressResponse
      } catch (error: unknown) {
        // oxlint-disable-next-line typescript/no-unnecessary-condition -- the signal can abort while the request is awaited.
        if (signal.aborted) return
        console.debug('compaction-progress: progress request failed', error)
      }
      // oxlint-disable-next-line typescript/no-unnecessary-condition -- the signal can abort while the request is awaited.
      if (signal.aborted) return
      if (body !== undefined) this.interval = body.pollIntervalMs
      this.publish(body?.progress ?? null)
      await pause(this.interval, signal)
    }
  }

  private publish(progress: CompactionProgress | null): void {
    if (progress === this.snapshot) return
    if (progress !== null && this.snapshot !== null
      && progress.sentAt === this.snapshot.sentAt && progress.readAt === this.snapshot.readAt) return
    this.snapshot = progress
    for (const listener of this.listeners) listener()
  }
}
