/** Which turn endings report a result, and the finished turns of live Sessions switched on. */
import { describe, expect, it, vi } from 'vitest'
import { createLiveSession } from '@deepseek-ai/dsh-agent-loop-testkit'
import { SessionId, type Session, type TurnEndReason } from '@deepseek-ai/dsh-session'
import { INTERRUPTED_MESSAGE, TurnWatcher, turnOutcome, type FinishedTurn } from '../src/turns.ts'
import { appendAssistant, appendPresented, mountSessions, rootContext } from './harness.ts'

const ERROR = { message: 'The model service is unavailable.', code: 'UNAVAILABLE' }

/** A Session store with a watcher that reports every finished turn of the subscribed ids. */
async function watch(subscribed: ReadonlySet<string>) {
  const ctx = rootContext()
  await mountSessions(ctx)
  const finished: FinishedTurn[] = []
  const fiber = ctx.plugin({
    name: 'turn-watcher-under-test',
    apply: (scope) => {
      new TurnWatcher(scope, { subscribed: id => subscribed.has(id), finished: (turn) => { finished.push(turn) } }).start()
    },
  })
  await fiber.await()
  const session = (id: string): Promise<Session> => createLiveSession(ctx, { id: SessionId(id) })
  return { ctx, fiber, finished, session }
}

function end(session: Session, turn: number, reason: TurnEndReason = { kind: 'completed' }): void {
  session.append('turn/end', { turn, reason })
}

describe('turn outcomes', () => {
  it('reports answers and failures, and nothing for endings without a result', () => {
    expect(turnOutcome({ kind: 'completed' })).toEqual({ kind: 'answered', cutOff: false })
    expect(turnOutcome({ kind: 'max-tokens' })).toEqual({ kind: 'answered', cutOff: true })
    expect(turnOutcome({ kind: 'error', error: ERROR })).toEqual({ kind: 'failed', message: ERROR.message })
    expect(turnOutcome({ kind: 'interrupted' })).toEqual({ kind: 'failed', message: INTERRUPTED_MESSAGE })
    for (const reason of [{ kind: 'user' }, { kind: 'parent' }, { kind: 'hook', reason: 'signed-out' }, { kind: 'disposed' }, { kind: 'legacy' }] as const) {
      expect(turnOutcome({ kind: 'aborted', reason })).toBeUndefined()
    }
    expect(turnOutcome({ kind: 'blocked' })).toBeUndefined()
    expect(turnOutcome({ kind: 'forked' })).toBeUndefined()
    // A plugin can merge its own ending into TurnEndReasonMap; it reports nothing.
    expect(turnOutcome({ kind: 'plugin-defined' } as never)).toBeUndefined()
  })
})

describe('turn watcher', () => {
  it('reports the finished turns of subscribed conversations with their last written answer and delivered files', async () => {
    const b = await watch(new Set(['watched']))
    const watched = await b.session('watched')
    const other = await b.session('other')
    watched.append('turn/start', { turn: 1 })
    appendAssistant(watched, 1, ['Looking at the files.'])
    appendPresented(watched, 1, ['/work/report.pdf', 'out/data.csv'])
    // A delivery recorded for another turn belongs to that turn's result.
    appendPresented(watched, 7, ['/work/other.txt'])
    appendAssistant(watched, 1, [{ type: 'reasoning', text: 'The build passed.' }, 'All set: ', 'the site builds.'])
    appendPresented(watched, 1, ['/work/report.pdf', '/work/notes.md'])
    appendAssistant(watched, 1, [])
    end(watched, 1)
    other.append('turn/start', { turn: 1 })
    appendAssistant(other, 1, ['Not watched.'])
    end(other, 1)

    expect(b.finished).toHaveLength(1)
    const [turn] = b.finished
    expect(turn).toMatchObject({ session: watched, turn: 1, outcome: { kind: 'answered', cutOff: false } })
    expect(typeof turn?.endedAt).toBe('number')
    expect(await turn?.read()).toEqual({
      kind: 'read', modelCalled: true, answer: 'All set: the site builds.', delivered: ['/work/report.pdf', 'out/data.csv', '/work/notes.md'],
    })
  })

  it('reads a turn without text, and a turn without a model call', async () => {
    const b = await watch(new Set(['watched']))
    const watched = await b.session('watched')
    watched.append('turn/start', { turn: 1 })
    appendAssistant(watched, 1, [' '])
    end(watched, 1, { kind: 'max-tokens' })
    watched.append('turn/start', { turn: 2 })
    end(watched, 2)
    expect(b.finished.map(turn => turn.outcome)).toEqual([{ kind: 'answered', cutOff: true }, { kind: 'answered', cutOff: false }])
    expect(await b.finished[0]?.read()).toEqual({ kind: 'read', modelCalled: true, answer: undefined, delivered: [] })
    expect(await b.finished[1]?.read()).toEqual({ kind: 'read', modelCalled: false, answer: undefined, delivered: [] })
  })

  it('skips endings without a result and reports failures', async () => {
    const b = await watch(new Set(['watched']))
    const watched = await b.session('watched')
    watched.append('turn/start', { turn: 1 })
    end(watched, 1, { kind: 'aborted', reason: { kind: 'user' } })
    watched.append('turn/start', { turn: 2 })
    end(watched, 2, { kind: 'blocked' })
    watched.append('turn/start', { turn: 3 })
    end(watched, 3, { kind: 'error', error: ERROR })
    expect(b.finished.map(turn => [turn.turn, turn.outcome])).toEqual([[3, { kind: 'failed', message: ERROR.message }]])
  })

  it('reads no answer for a turn that opened before the watcher, or whose events cannot be read', async () => {
    const b = await watch(new Set(['watched']))
    const watched = await b.session('watched')
    // turn/end without a recorded turn/start, as after the plugin loads mid-turn.
    end(watched, 4)
    expect(await b.finished[0]?.read()).toEqual({ kind: 'unread' })
    // A turn/start of another turn does not locate this one.
    watched.append('turn/start', { turn: 5 })
    end(watched, 6)
    expect(await b.finished[1]?.read()).toEqual({ kind: 'unread' })

    const warn = vi.spyOn(b.fiber.ctx.logger, 'warn')
    watched.append('turn/start', { turn: 7 })
    end(watched, 7)
    vi.spyOn(watched, 'readEvents').mockRejectedValueOnce(new Error('the log is closed'))
    expect(await b.finished[2]?.read()).toEqual({ kind: 'unread' })
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('could not read turn'), 7, 'watched', expect.any(Error))
  })

  it('forgets the open turn of a disposed Session and stops listening on unload', async () => {
    const b = await watch(new Set(['watched']))
    const holder = b.ctx.plugin({ name: 'session-holder', inject: ['sessions', 'sessionData'], apply: () => {} })
    await holder.await()
    const first = await createLiveSession(holder.ctx, { id: SessionId('watched') })
    first.append('turn/start', { turn: 1 })
    await holder.dispose()
    expect(b.ctx.sessions.get(SessionId('watched'))).toBeUndefined()
    // The recreated conversation's turn 1 has no recorded start, so its events are not read.
    const again = await b.session('watched')
    end(again, 1)
    expect(await b.finished[0]?.read()).toEqual({ kind: 'unread' })

    await b.fiber.dispose()
    again.append('turn/start', { turn: 2 })
    end(again, 2)
    expect(b.finished).toHaveLength(1)
  })
})
