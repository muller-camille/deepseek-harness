/**
 * Per-Session progress of running compaction summary requests. While a request streams, its model server is read
 * every poll interval, one reading at a time; the latest reading is kept until the request ends or its server is no
 * longer configured.
 */

import type { RequestId, SummaryRequest } from './server.ts'
import type { CompactionProgress, ProgressFailure, ServerReading } from './types.ts'
import { pause } from './pause.ts'

/** What the watcher needs from its plugin. */
export interface WatcherOptions<Server> {
  /**
   * Read the time between the end of one reading and the start of the next, and before the first; read before each
   * wait, so a change applies from the next wait.
   * @returns milliseconds.
   */
  readonly pollIntervalMs: () => number
  /** Host clock. */
  readonly now: () => number
  /** A new id for each summary request. */
  readonly requestId: () => RequestId
  /**
   * Take one reading; must not reject.
   * @param server - the request's model server.
   * @param request - when the request was sent, and its id once a header carried it.
   * @param signal - aborted when the request ends.
   * @returns the reading.
   */
  readonly read: (server: Server, request: SummaryRequest, signal: AbortSignal) => Promise<ServerReading>
  /**
   * Report a reading that failed for a different reason than the request's previous reading.
   * @param server - the request's model server.
   * @param failure - why the reading failed.
   */
  readonly onFailure: (server: Server, failure: ProgressFailure) => void
}

interface Watch<Server> {
  /** The server the next reading asks; `reconcile` replaces it. */
  server: Server
  readonly sentAt: number
  readonly requestId: RequestId
  /** Whether a request header carried `requestId` to the server. */
  idSent: boolean
  readonly abort: AbortController
  progress: CompactionProgress | null
}

/** Running summary requests by Session, each with its latest reading. */
export class ProgressWatcher<Server> {
  private readonly watches = new Map<string, Watch<Server>>()

  /**
   * @param options - poll interval, clock, id source, reader, and failure report.
   */
  constructor(private readonly options: WatcherOptions<Server>) {}

  /**
   * Pass one summary request's chunks through unchanged while reading its server. A later request of the same
   * Session replaces this one's readings.
   * @param sessionId - Session the request summarizes.
   * @param server - model server the request goes to.
   * @param stream - the request's chunks.
   * @returns the same chunks, in order.
   */
  watch<Chunk>(sessionId: string, server: Server, stream: () => AsyncIterable<Chunk>): AsyncIterable<Chunk> {
    const watches = this.watches
    const begin = (): Watch<Server> => this.begin(sessionId, server)
    return (async function* (): AsyncIterable<Chunk> {
      const watch = begin()
      try {
        yield* stream()
      } finally {
        watch.abort.abort()
        if (watches.get(sessionId) === watch) watches.delete(sessionId)
      }
    })()
  }

  /**
   * The id to send in a header with a Session's running summary request; readings then match the server's slot by
   * this id. Call it while the request's headers are prepared, which happens after `watch` starts the stream.
   * @param sessionId - Session the request summarizes.
   * @returns the id, or undefined while no summary request of the Session runs.
   */
  sendRequestId(sessionId: string): RequestId | undefined {
    const watch = this.watches.get(sessionId)
    if (watch === undefined) return undefined
    watch.idSent = true
    return watch.requestId
  }

  /**
   * The latest reading of a Session's running summary request.
   * @param sessionId - the Session.
   * @returns the reading, or null while none runs or before its first reading.
   */
  progress(sessionId: string): CompactionProgress | null {
    return this.watches.get(sessionId)?.progress ?? null
  }

  /**
   * Point each running request at its server's current configuration. A request whose server is no longer configured
   * stops being read and loses its reading, while its stream continues; every other request takes its next reading
   * from the server `current` returns.
   * @param current - the current configuration of a request's server, or `undefined` when it is no longer configured.
   */
  reconcile(current: (server: Server) => Server | undefined): void {
    for (const [sessionId, watch] of this.watches) {
      const server = current(watch.server)
      if (server !== undefined) {
        watch.server = server
        continue
      }
      watch.abort.abort()
      this.watches.delete(sessionId)
    }
  }

  /** Stop reading every server; the streams themselves continue. */
  dispose(): void {
    for (const watch of this.watches.values()) watch.abort.abort()
    this.watches.clear()
  }

  private begin(sessionId: string, server: Server): Watch<Server> {
    const watch: Watch<Server> = {
      server, sentAt: this.options.now(), requestId: this.options.requestId(), idSent: false, abort: new AbortController(), progress: null,
    }
    this.watches.get(sessionId)?.abort.abort()
    this.watches.set(sessionId, watch)
    void this.poll(watch)
    return watch
  }

  private async poll(watch: Watch<Server>): Promise<void> {
    const { signal } = watch.abort
    let failure: ProgressFailure | null = null
    for (;;) {
      await pause(this.options.pollIntervalMs(), signal)
      if (signal.aborted) return
      const request = { sentAt: watch.sentAt, requestId: watch.idSent ? watch.requestId : null }
      const server = watch.server
      const reading = await this.options.read(server, request, signal)
      // oxlint-disable-next-line typescript/no-unnecessary-condition -- the request can end while the reading runs.
      if (signal.aborted) return
      watch.progress = { sentAt: watch.sentAt, readAt: this.options.now(), reading }
      const next = reading.state === 'unavailable' ? reading.failure : null
      if (next !== null && !sameFailure(failure, next)) this.options.onFailure(server, next)
      failure = next
    }
  }
}

function sameFailure(left: ProgressFailure | null, right: ProgressFailure): boolean {
  if (left === null) return false
  if (left.reason === 'http' || right.reason === 'http') {
    return left.reason === 'http' && right.reason === 'http' && left.status === right.status
  }
  return left.reason === right.reason
}
