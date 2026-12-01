/** Session event builders for transcript tests. */
import { brandNumber, brandString } from '@deepseek-ai/dsh-brand'
import type { ContentBlock, MessageId, ToolCallId } from '@deepseek-ai/dsh-llm'
import type { SessionEvent, SessionSeq } from '@deepseek-ai/dsh-session'
import type {} from '@deepseek-ai/dsh-session-title'

const seqOf = (value: number): SessionSeq => brandNumber<SessionSeq>(value)

/** Build a title event. */
export function title(seq: number, text: string): SessionEvent<'session/title'> {
  return { type: 'session/title', seq: seqOf(seq), time: seq, data: { title: text, messageSeqs: [], source: { kind: 'fallback' } } }
}

/** Build a turn start. */
export function start(seq: number): SessionEvent<'turn/start'> {
  return { type: 'turn/start', seq: seqOf(seq), time: seq, data: { turn: 1 } }
}

/** Build a completed turn end. */
export function end(seq: number): SessionEvent<'turn/end'> {
  return { type: 'turn/end', seq: seqOf(seq), time: seq, data: { turn: 1, reason: { kind: 'completed' } } }
}

/** Build a human message. */
export function user(seq: number, text: string): SessionEvent<'user/message'> {
  return {
    type: 'user/message', seq: seqOf(seq), time: seq, surfaceOp: 'append',
    data: { role: 'user', id: brandString<MessageId>(`user-${String(seq)}`), source: { kind: 'user' }, content: [{ type: 'text', text }] },
  }
}

/** Build an assistant message. */
export function assistant(seq: number, content: ContentBlock[]): SessionEvent<'assistant/message'> {
  return {
    type: 'assistant/message', seq: seqOf(seq), time: seq, surfaceOp: 'append',
    data: {
      turn: 1, step: 1, stream: [],
      message: { role: 'assistant', id: brandString<MessageId>(`assistant-${String(seq)}`), source: { kind: 'model', provider: 'test', model: 'test' }, content },
    },
  }
}

/** Build a tool call. */
export function toolCall(seq: number, id: string, name: string, argumentsText: string): SessionEvent<'tool/call'> {
  return { type: 'tool/call', seq: seqOf(seq), time: seq, data: { turn: 1, step: 1, callId: brandString<ToolCallId>(id), name, arguments: argumentsText } }
}

/** Build a tool result. */
export function toolResult(seq: number, id: string, text: string): SessionEvent<'tool/result'> {
  return {
    type: 'tool/result', seq: seqOf(seq), time: seq, surfaceOp: 'append',
    data: {
      turn: 1, step: 1,
      message: {
        role: 'tool', id: brandString<MessageId>(`result-${String(seq)}`), source: { kind: 'tool', callId: brandString<ToolCallId>(id) },
        toolCallId: brandString<ToolCallId>(id), content: [{ type: 'text', text }],
      },
    },
  }
}

/** A titled one-turn conversation with a tool call, a tool result, and a final reply. */
export function conversation(reply: string): SessionEvent[] {
  return [
    title(0, 'Release <plan>'),
    start(1),
    user(2, 'Build the <b>site</b>'),
    assistant(3, [{ type: 'text', text: 'Running a build.' }, { type: 'tool-call', id: brandString<ToolCallId>('call-1'), name: 'shell', arguments: '{"command":"make"}' }]),
    toolCall(4, 'call-1', 'shell', '{"command":"make"}'),
    toolResult(5, 'call-1', 'built <details>ok</details>'),
    assistant(6, [{ type: 'text', text: reply }]),
    end(7),
  ]
}
