// @vitest-environment jsdom
/** The Skills page's controller: the followed list, and the outcomes of reads and writes. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { RemoteError, TestRemote } from '@deepseek-ai/dsh-client-test-runtime'
import type { RemoteFailure } from '@deepseek-ai/dsh-typert-protocol'
import { skillFailure, SkillsController } from '../src/client/skills-store.ts'
import type { ManagedSkillList, SkillDocument, SkillDraft, SkillRevision } from '../src/types.ts'

const contexts: Context[] = []
afterEach(async () => {
  for (const ctx of contexts.splice(0)) await ctx.fiber.dispose()
})

const LIST: ManagedSkillList = {
  root: '/home/me/.dsh/skills',
  complete: true,
  skills: [{ name: 'notes', description: 'Summarize', source: 'user-dsh', userInvocable: true, modelInvocable: true, editable: true }],
}
const DRAFT: SkillDraft = { name: 'notes', description: 'Summarize', whenToUse: '', body: '', userInvocable: true, modelInvocable: true }
const REVISION = 'r1' as SkillRevision

/** Script a controller over a Remote double. */
function controller(skillManager: Record<string, unknown>) {
  const ctx = new Context()
  contexts.push(ctx)
  new TestRemote(ctx, { skillManager })
  const instance = new SkillsController(ctx)
  return { ctx, instance, face: instance.face() }
}

/** A watch that yields the lists, then stays open until its signal ends it. */
function openWatch(...lists: ManagedSkillList[]) {
  const signals: AbortSignal[] = []
  async function* watch(signal: AbortSignal): AsyncGenerator<ManagedSkillList> {
    signals.push(signal)
    for (const list of lists) yield list
    await new Promise<void>((resolve) => { signal.addEventListener('abort', () => { resolve() }, { once: true }) })
  }
  return { watch, signals }
}

describe('skillFailure', () => {
  it('maps each refusal onto the page\'s failure kinds', () => {
    const failures: [RemoteFailure, ReturnType<typeof skillFailure>][] = [
      [new RemoteError('skill-manager/invalid', 'bad', { name: 'x', problems: ['name-invalid'] }), { kind: 'problems', problems: ['name-invalid'] }],
      [new RemoteError('skill-manager/name-taken', 'taken', { name: 'x' }), { kind: 'problems', problems: ['name-taken'] }],
      [new RemoteError('skill-manager/conflict', 'changed', { name: 'x' }), { kind: 'conflict' }],
      [new RemoteError('skill-manager/not-editable', 'gone', { name: 'x' }), { kind: 'not-editable' }],
      [new RemoteError('skill-manager/failed', 'disk full', { operation: 'save', name: 'x' }), { kind: 'failed', message: 'disk full' }],
      [new RemoteError('gateway/internal', 'carrier lost', {}), { kind: 'unknown' }],
    ]
    for (const [error, failure] of failures) expect(skillFailure(error)).toEqual(failure)
  })
})

describe('SkillsController', () => {
  it('follows the list once the page asks, and closes the stream on disposal', async () => {
    const { watch, signals } = openWatch(LIST)
    const { instance, face } = controller({ watchSkills: vi.fn(watch) })
    expect(face.hooks.skills.getSnapshot()).toEqual({ status: 'idle', list: undefined })
    face.retry()
    expect(face.hooks.skills.getSnapshot().status).toBe('idle')
    face.ensure()
    expect(face.hooks.skills.getSnapshot().status).toBe('loading')
    await vi.waitFor(() => { expect(face.hooks.skills.getSnapshot()).toEqual({ status: 'ready', list: LIST }) })
    face.ensure()
    expect(signals).toHaveLength(1)
    await instance.dispose()
    expect(signals[0]?.aborted).toBe(true)
  })

  it('keeps the last list when the stream fails, and follows again on retry', async () => {
    const warn = vi.fn()
    let opened = 0
    async function* watch(): AsyncGenerator<ManagedSkillList> {
      opened += 1
      yield LIST
    }
    const { ctx, face } = controller({ watchSkills: watch })
    ctx.logger.warn = warn as never
    face.ensure()
    await vi.waitFor(() => { expect(face.hooks.skills.getSnapshot()).toEqual({ status: 'error', list: LIST }) })
    expect(warn).toHaveBeenCalledWith('skills stream failed: %s', expect.any(Error))
    face.ensure()
    expect(opened).toBe(1)
    face.retry()
    expect(face.hooks.skills.getSnapshot().status).toBe('loading')
    await vi.waitFor(() => { expect(opened).toBe(2) })
  })

  it('closes without a stream', async () => {
    const { instance } = controller({})
    await expect(instance.dispose()).resolves.toBeUndefined()
  })

  it('returns each read, save, and removal, or the failure it met', async () => {
    const document: SkillDocument = { draft: DRAFT, revision: REVISION, path: '/home/me/.dsh/skills/notes/SKILL.md' }
    const read = vi.fn()
      .mockResolvedValueOnce({ ok: true, value: document })
      .mockResolvedValueOnce({ ok: false, error: new RemoteError('skill-manager/not-editable', 'gone', { name: 'notes' }) })
    const save = vi.fn()
      .mockResolvedValueOnce({ ok: true, value: { kind: 'unlisted', path: document.path } })
      .mockResolvedValueOnce({ ok: false, error: new RemoteError('skill-manager/conflict', 'changed', { name: 'notes' }) })
    const remove = vi.fn()
      .mockResolvedValueOnce({ ok: true, value: undefined })
      .mockResolvedValueOnce({ ok: false, error: new RemoteError('gateway/cancelled', 'cancelled', {}) })
    const { face } = controller({ readSkill: read, saveSkill: save, removeSkill: remove })

    expect(await face.read('notes')).toEqual({ kind: 'read', document })
    expect(await face.read('notes')).toEqual({ kind: 'failed', failure: { kind: 'not-editable' } })
    expect(await face.save(DRAFT, REVISION)).toEqual({ kind: 'saved', outcome: { kind: 'unlisted', path: document.path } })
    expect(await face.save(DRAFT)).toEqual({ kind: 'failed', failure: { kind: 'conflict' } })
    expect(await face.remove('notes')).toEqual({ kind: 'removed' })
    expect(await face.remove('notes')).toEqual({ kind: 'failed', failure: { kind: 'unknown' } })
    expect(save.mock.calls).toEqual([[DRAFT, REVISION], [DRAFT, undefined]])
  })
})
