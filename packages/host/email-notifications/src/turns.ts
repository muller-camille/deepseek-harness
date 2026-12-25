/**
 * Turn-end observation: which endings report a result, and the finished turns of the conversations switched on.
 * `turn/end` is the exact settlement of a turn and carries why it ended; `agent/turn-stopping` is not used because it
 * also fires for a turn a listener keeps alive.
 */

import type { Context } from '@deepseek-ai/cordis'
import { brandNumber } from '@deepseek-ai/dsh-brand'
import type {
  AssistantMessage, Session, SessionEvent, SessionId, SessionLogOffset, SessionSeq, TurnEndReason,
} from '@deepseek-ai/dsh-session'
// Type-only: the `deliverables/presented` Session event that records files a turn delivered.
import type {} from '@deepseek-ai/dsh-tool-present/types'
import type { TurnOutcome } from './message.ts'

/** What an email reports for a turn that Harness closed after it exited mid-turn. */
export const INTERRUPTED_MESSAGE = 'Harness exited before this turn finished.'

/**
 * The result a turn ending reports.
 * @param reason - why the turn ended.
 * @returns the outcome an email reports, or undefined when the ending reports nothing.
 */
export function turnOutcome(reason: TurnEndReason): TurnOutcome | undefined {
  switch (reason.kind) {
    case 'completed':
      return { kind: 'answered', cutOff: false }
    case 'max-tokens':
      return { kind: 'answered', cutOff: true }
    case 'error':
      return { kind: 'failed', message: reason.error.message }
    case 'interrupted':
      // Resume closes a turn that a process exit cut short, so the turn never delivered its result.
      return { kind: 'failed', message: INTERRUPTED_MESSAGE }
    case 'aborted':
      // Stopped by the user, a parent agent, a hook, or shutdown: the turn has no result to report.
      return undefined
    case 'blocked':
      // A pre-step policy refused the input before any model call.
      return undefined
    case 'forked':
      // Only fork seeds carry this marker; no turn of a running conversation ended.
      return undefined
    default:
      // TurnEndReasonMap is merge-extensible: a plugin-defined ending reports nothing until its owner defines a result.
      return undefined
  }
}

/** What a finished turn's events hold, as its email reports them. */
export type TurnContent =
  /** The turn opened before this plugin started, or its events could not be read. */
  | { readonly kind: 'unread' }
  | {
    readonly kind: 'read'
    /** Whether the turn recorded an assistant message; a turn whose input was withdrawn before any model call has none. */
    readonly modelCalled: boolean
    /** The last non-empty text the model wrote in the turn, or undefined when it wrote none. */
    readonly answer: string | undefined
    /** Paths of the files the turn delivered through `present`, in delivery order, each once, as the events record them. */
    readonly delivered: readonly string[]
  }

/** One finished turn of a conversation switched on, before its events are read. */
export interface FinishedTurn {
  readonly session: Session
  readonly turn: number
  readonly outcome: TurnOutcome
  /** Epoch milliseconds of the `turn/end` event. */
  readonly endedAt: number
  /**
   * Read the turn's answer and delivered files from its events.
   * @returns what the events hold, or `unread` when they cannot be located or read.
   */
  readonly read: () => Promise<TurnContent>
}

/** What the watcher reads and reports. */
export interface TurnWatcherDeps {
  /**
   * Whether a conversation emails its results.
   * @param sessionId - the conversation whose turn ended.
   * @returns true while it is switched on.
   */
  subscribed(sessionId: SessionId): boolean
  /**
   * Report one finished turn whose ending has a result.
   * @param turn - the turn.
   */
  finished(turn: FinishedTurn): void
}

function textOf(content: AssistantMessage['content']): string {
  return content.flatMap(block => block.type === 'text' ? [block.text] : []).join('')
}

function offset(seq: SessionSeq): SessionLogOffset {
  return brandNumber<SessionLogOffset>(seq)
}

/**
 * Watches the turns of every Session and reports each finished turn of a conversation switched on. It keeps only the
 * position of each open turn; the answer and the delivered files are read from the turn's events when its email is
 * composed.
 */
export class TurnWatcher {
  /** The `turn/start` position of each Session's open turn. */
  private readonly starts = new Map<SessionId, { readonly turn: number; readonly seq: SessionSeq }>()

  /**
   * @param ctx - plugin context that owns the listeners and the log.
   * @param deps - the subscription check and the report.
   */
  constructor(private readonly ctx: Context, private readonly deps: TurnWatcherDeps) {}

  /** Listen to Session events; the listeners leave with the plugin context. */
  start(): void {
    this.ctx.on('session/event', (session, event) => { this.event(session, event) })
    this.ctx.on('session/disposed', (session) => { this.starts.delete(session.id) })
  }

  private event(session: Session, event: SessionEvent): void {
    if (event.type === 'turn/start') {
      this.starts.set(session.id, { turn: event.data.turn, seq: event.seq })
      return
    }
    if (event.type !== 'turn/end') return
    const start = this.starts.get(session.id)
    this.starts.delete(session.id)
    if (!this.deps.subscribed(session.id)) return
    const outcome = turnOutcome(event.data.reason)
    if (outcome === undefined) return
    const { turn } = event.data
    // A turn that opened before this plugin started has no recorded position, so its events cannot be located.
    const from = start?.turn === turn ? start.seq : undefined
    this.deps.finished({
      session, turn, outcome, endedAt: event.time,
      read: () => from === undefined ? Promise.resolve({ kind: 'unread' }) : this.readTurn(session, turn, from, event.seq),
    })
  }

  private async readTurn(session: Session, turn: number, from: SessionSeq, to: SessionSeq): Promise<TurnContent> {
    let events: readonly SessionEvent[]
    try {
      events = await session.readEvents(offset(from), offset(to))
    } catch (error: unknown) {
      this.ctx.logger.warn('email-notifications: could not read turn %d of %s; the email omits the answer and files', turn, session.id, error)
      return { kind: 'unread' }
    }
    let modelCalled = false
    let answer: string | undefined
    const delivered = new Set<string>()
    for (const event of events) {
      if (event.type === 'deliverables/presented' && event.data.turn === turn) {
        for (const file of event.data.files) delivered.add(file.path)
        continue
      }
      if (event.type !== 'assistant/message' || event.data.turn !== turn) continue
      modelCalled = true
      const text = textOf(event.data.message.content)
      if (text.trim() !== '') answer = text
    }
    return { kind: 'read', modelCalled, answer, delivered: [...delivered] }
  }
}
