import type { Context } from '@deepseek-ai/cordis'
import type {
  CompactionSummaryNode, ConversationMatch, ConversationNodeContext, ConversationNodeDefinition,
} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-compaction/types'
import { chatNode, contextLocation } from './common.ts'
import { compactSource, compactSummary, updateCompactionState } from './command.ts'

declare module '../contract/chat-nodes.ts' {
  interface ChatNodeDataMap {
    /** Automatic compaction progress or committed checkpoint. */
    compaction: CompactionSummaryNode | CompactionProgress
  }
}

/** Progress without a committed summary; terminal states never animate. */
export type CompactionProgress = {
  readonly kind: 'compaction-progress'
} & (
  /** `startedAt` is the `compaction/start` event time, which the running row's clock counts from. */
  | { readonly status: 'running'; readonly startedAt: number }
  | { readonly status: 'interrupted' }
  | { readonly status: 'ended'; readonly error?: string }
)

interface CompactionState {
  readonly ended?: ConversationMatch
  readonly summary?: ConversationMatch
  readonly checkpoint?: ConversationMatch
}

function fallbackState(context: ConversationNodeContext<CompactionState>): CompactionState {
  const ended = context.matches.find(match => match.event.type === 'compaction/end')
  const summary = context.matches.find(match => match.event.type === 'compaction/summary')
  const checkpoint = context.matches.find(match => compactSource(match.event) !== undefined)
  return {
    ...ended === undefined ? {} : { ended },
    ...summary === undefined ? {} : { summary },
    ...checkpoint === undefined ? {} : { checkpoint },
  }
}

/** Progress without a committed summary: ended by `compaction/end`, else interrupted by a closed turn, else running. */
function compactionProgress(ended: ConversationMatch | undefined, closed: boolean, startedAt: number): CompactionProgress {
  const event = ended?.event
  if (event?.type === 'compaction/end') {
    const { error } = event.data
    return { kind: 'compaction-progress', status: 'ended', ...error === undefined ? {} : { error } }
  }
  if (closed) return { kind: 'compaction-progress', status: 'interrupted' }
  return { kind: 'compaction-progress', status: 'running', startedAt }
}

/** Automatic compaction lifecycle and landed checkpoint Definition. */
export const compactionDefinition: ConversationNodeDefinition<CompactionState> = {
  kind: 'compaction',
  target: 'chat',
  match: (event) => {
    const checkpoint = compactSource(event)
    if (checkpoint !== undefined && checkpoint.sourceCommandId === undefined) {
      return { id: checkpoint.compactionId, role: 'update' }
    }
    if (event.type === 'compaction/start'
      || event.type === 'compaction/summary'
      || event.type === 'compaction/end') {
      if (event.data.sourceCommandId !== undefined) return null
      const compactionId: unknown = event.data.compactionId
      if (typeof compactionId !== 'string' || compactionId === '') return null
      return { id: compactionId, role: event.type === 'compaction/start' ? 'start' : 'update' }
    }
    return null
  },
  start: () => ({}),
  update: (context, match) => match.event.type === 'compaction/end'
    ? { ...context.state, ended: match }
    : updateCompactionState(context.state, match),
  buildViewNode: (context) => {
    const state = context.state ?? fallbackState(context)
    if (state.checkpoint === undefined) {
      const anchor = context.start ?? state.ended
      if (anchor === undefined) return null
      const location = contextLocation(context)
      const closed = (location.kind === 'turn' || location.kind === 'step') && location.turn.status === 'closed'
      const progress = compactionProgress(state.ended, closed, anchor.event.time)
      return chatNode(context, 'compaction', anchor.event.seq, progress)
    }
    const marker = compactSummary(state.summary, state.checkpoint)
    return chatNode(context, 'compaction', marker.seq, marker)
  },
}

/**
 * Register the automatic-compaction business contribution.
 * @param ctx - owning UI Conversation context.
 */
export function registerCompactionConversationNode(ctx: Context): void {
  ctx.uiConversation.events.register(compactionDefinition)
}
