/** The `skillManager` service over a real skill registry and filesystem skill provider in temp folders. */
import { mkdir, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { remoteErrorOf, type RemoteFailure } from '@deepseek-ai/dsh-typert-protocol'
import SkillManager from '../src/index.ts'
import { resolveManagedRoot } from '../src/root.ts'
import { revisionOf } from '../src/skill-file.ts'
import type { ManagedSkillList, SkillDraft, SkillManagerChange } from '../src/index.ts'
import { HostBenches, writeSkill } from './host-fixture.ts'

const benches = new HostBenches()
afterEach(async () => { await benches.cleanup() })

const DRAFT: SkillDraft = {
  name: 'release-notes',
  description: 'Write release notes: group changes by area.',
  whenToUse: 'When a release is cut',
  body: '1. Read the merged changes.\n2. Group them.',
  userInvocable: true,
  modelInvocable: true,
}

/**
 * Run a call that must refuse.
 * @param call - the call.
 * @returns the Remote failure it threw.
 */
async function refusal(call: () => Promise<unknown>): Promise<RemoteFailure> {
  try {
    await call()
  } catch (error) {
    const failure = remoteErrorOf(error)
    if (failure === undefined) throw error
    return failure
  }
  throw new Error('the call did not refuse')
}

describe('resolveManagedRoot', () => {
  it('defaults to the skills folder of $DSH_HOME and resolves a configured folder', () => {
    expect(resolveManagedRoot({}, { DSH_HOME: '/srv/dsh' })).toBe(join('/srv/dsh', 'skills'))
    expect(resolveManagedRoot({ root: '~/team-skills' })).toBe(join(homedir(), 'team-skills'))
    expect(resolveManagedRoot({ root: 'relative/skills' })).toBe(resolve('relative/skills'))
  })

  it('refuses an empty configured root', () => {
    expect(() => SkillManager.Config({ root: '' })).toThrow()
    expect(SkillManager.Config({})).toEqual({})
  })
})

describe('list', () => {
  it('lists every resolved skill and marks only the managed root\'s folder skills editable', async () => {
    const bench = await benches.create()
    const own = await writeSkill(bench.root, 'own', 'name: own\ndescription: Own skill\nwhenToUse: Daily')
    await writeSkill(bench.root, 'quiet', 'name: quiet\ndescription: Model only\nuser-invocable: false')
    await writeSkill(bench.root, 'manual', 'name: manual\ndescription: People only\ndisable-model-invocation: true')
    await writeFile(join(bench.root, 'flat.md'), '---\nname: flat\ndescription: Flat file\n---\n\nFlat.\n')
    await writeSkill(bench.root, 'renamed', 'name: other-name\ndescription: Folder and name differ')
    const elsewhere = await writeSkill(join(bench.base, 'elsewhere'), 'linked', 'name: linked\ndescription: Linked folder')
    await symlink(join(bench.base, 'elsewhere', 'linked'), join(bench.root, 'linked'))
    await writeSkill(bench.root, 'shadowed', 'name: shadowed\ndescription: User copy')
    const project = await writeSkill(join(bench.project, '.dsh', 'skills'), 'shadowed', 'name: shadowed\ndescription: Project copy')
    const bundled = await writeSkill(bench.bundled, 'bundled-guide', 'name: bundled-guide\ndescription: Shipped')

    const list = await bench.manager.listSkills()

    expect(list.root).toBe(bench.root)
    expect(list.complete).toBe(true)
    expect(list.skills).toEqual([
      { name: 'bundled-guide', description: 'Shipped', source: 'bundled', path: bundled, userInvocable: true, modelInvocable: true, editable: false },
      { name: 'flat', description: 'Flat file', source: 'user-dsh', path: join(bench.root, 'flat.md'), userInvocable: true, modelInvocable: true, editable: false },
      { name: 'linked', description: 'Linked folder', source: 'user-dsh', path: elsewhere, userInvocable: true, modelInvocable: true, editable: false },
      { name: 'manual', description: 'People only', source: 'user-dsh', path: join(bench.root, 'manual', 'SKILL.md'), userInvocable: true, modelInvocable: false, editable: true },
      { name: 'other-name', description: 'Folder and name differ', source: 'user-dsh', path: join(bench.root, 'renamed', 'SKILL.md'), userInvocable: true, modelInvocable: true, editable: false },
      { name: 'own', description: 'Own skill', whenToUse: 'Daily', source: 'user-dsh', path: own, userInvocable: true, modelInvocable: true, editable: true },
      { name: 'quiet', description: 'Model only', source: 'user-dsh', path: join(bench.root, 'quiet', 'SKILL.md'), userInvocable: false, modelInvocable: true, editable: true },
      { name: 'shadowed', description: 'Project copy', source: 'project-dsh', path: project, userInvocable: true, modelInvocable: true, editable: false },
    ])
  })

  it('lists no editable skill while the managed root does not exist', async () => {
    const bench = await benches.create()
    await writeSkill(bench.bundled, 'bundled-guide', 'name: bundled-guide\ndescription: Shipped')
    const list = await bench.manager.listSkills()
    expect(list.skills.map(skill => [skill.name, skill.editable])).toEqual([['bundled-guide', false]])
  })
})

describe('save', () => {
  it('creates a skill the filesystem provider reads back with the same fields, and publishes the change', async () => {
    const bench = await benches.create()
    const changes: SkillManagerChange[] = []
    const catalogChanges = vi.fn()
    bench.ctx.on('skill-manager/changed', (change) => { changes.push(change) })
    bench.ctx.on('skills/change', catalogChanges)
    await bench.manager.listSkills()

    const outcome = await bench.manager.saveSkill({ ...DRAFT, name: ' release-notes ', body: `\n\n${DRAFT.body}\n\n` })

    const file = join(bench.root, 'release-notes', 'SKILL.md')
    expect(outcome).toEqual({
      kind: 'listed',
      skill: {
        name: 'release-notes', description: DRAFT.description, whenToUse: DRAFT.whenToUse, source: 'user-dsh', path: file,
        userInvocable: true, modelInvocable: true, editable: true,
      },
    })
    expect(await readFile(file, 'utf8')).toBe([
      '---',
      'name: release-notes',
      'description: "Write release notes: group changes by area."',
      'whenToUse: When a release is cut',
      '---',
      '',
      DRAFT.body,
      '',
    ].join('\n'))
    expect((await stat(file)).mode & 0o777).toBe(0o644)
    expect(changes).toEqual([{ kind: 'created', name: 'release-notes', path: file }])
    expect(catalogChanges).toHaveBeenCalled()
    const definition = await bench.ctx.skills.get('release-notes', { cwd: bench.project })
    expect(definition).toMatchObject({
      description: DRAFT.description, whenToUse: DRAFT.whenToUse, content: DRAFT.body,
      invocation: { userInvocable: true, modelInvocable: true },
    })
    expect((await bench.manager.readSkill('release-notes')).draft).toEqual(DRAFT)
  })

  it('writes the switches only when they are off and omits empty guidance and body', async () => {
    const bench = await benches.create()
    const draft = { ...DRAFT, whenToUse: '  ', body: '', userInvocable: false, modelInvocable: false }
    await bench.manager.saveSkill(draft)
    const file = join(bench.root, 'release-notes', 'SKILL.md')
    expect(await readFile(file, 'utf8')).toBe([
      '---',
      'name: release-notes',
      'description: "Write release notes: group changes by area."',
      'user-invocable: false',
      'disable-model-invocation: true',
      '---',
      '',
    ].join('\n'))
    expect((await bench.manager.readSkill('release-notes')).draft).toEqual({ ...draft, whenToUse: '' })
    const [skill] = (await bench.manager.listSkills()).skills
    expect(skill).toMatchObject({ name: 'release-notes', userInvocable: false, modelInvocable: false, editable: true })
  })

  it('refuses a draft with problems and writes nothing', async () => {
    const bench = await benches.create()
    const failure = await refusal(() => bench.manager.saveSkill({ ...DRAFT, name: 'Release Notes', description: ' ' }))
    expect(failure.code).toBe('skill-manager/invalid')
    expect(failure.details).toEqual({ name: 'Release Notes', problems: ['name-invalid', 'description-missing'] })
    await expect(stat(bench.root)).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('refuses a new skill whose name a listed skill or a managed folder uses', async () => {
    const bench = await benches.create()
    await writeSkill(bench.bundled, 'release-notes', 'name: release-notes\ndescription: Shipped')
    const listed = await refusal(() => bench.manager.saveSkill(DRAFT))
    expect(listed.code).toBe('skill-manager/name-taken')
    expect(listed.details).toEqual({ name: 'release-notes' })
    await expect(stat(join(bench.root, 'release-notes'))).rejects.toMatchObject({ code: 'ENOENT' })

    await mkdir(join(bench.root, 'draft-notes'), { recursive: true })
    const folder = await refusal(() => bench.manager.saveSkill({ ...DRAFT, name: 'draft-notes' }))
    expect(folder.code).toBe('skill-manager/name-taken')
  })

  it('fails when the managed root cannot be created', async () => {
    const bench = await benches.create()
    await mkdir(bench.home, { recursive: true })
    await writeFile(bench.root, 'a file where the folder belongs')
    const failure = await refusal(() => bench.manager.saveSkill(DRAFT))
    expect(failure.code).toBe('skill-manager/failed')
    expect(failure.details).toEqual({ operation: 'save', name: 'release-notes' })
    expect(failure.message).toContain('could not save skill "release-notes"')
  })

  it('refuses a new skill whose folder name an unlisted entry uses, and fails when the folder cannot be created', async () => {
    const bench = await benches.create()
    await mkdir(bench.root, { recursive: true })
    await symlink(join(bench.base, 'missing', 'target'), join(bench.root, 'dangling'))
    expect((await refusal(() => bench.manager.saveSkill({ ...DRAFT, name: 'dangling' }))).code).toBe('skill-manager/name-taken')
    const long = await refusal(() => bench.manager.saveSkill({ ...DRAFT, name: 'a'.repeat(300) }))
    expect(long.code).toBe('skill-manager/failed')
    expect(long.details).toEqual({ operation: 'save', name: 'a'.repeat(300) })
  })

  it('replaces an editable skill when the revision matches and keeps the frontmatter keys the draft does not own', async () => {
    const bench = await benches.create()
    const file = await writeSkill(bench.root, 'release-notes',
      'name: release-notes\ndescription: Old\nwhenToUse: Old guidance\nmetadata:\n  owner: docs\nuser-invocable: false', 'Old body.')
    const changes: SkillManagerChange[] = []
    bench.ctx.on('skill-manager/changed', (change) => { changes.push(change) })

    const document = await bench.manager.readSkill('release-notes')
    expect(document).toMatchObject({
      draft: {
        name: 'release-notes', description: 'Old', whenToUse: 'Old guidance', body: 'Old body.',
        userInvocable: false, modelInvocable: true,
      },
      path: file,
    })
    const outcome = await bench.manager.saveSkill({ ...DRAFT, whenToUse: '' }, document.revision)

    expect(outcome).toMatchObject({ kind: 'listed', skill: { name: 'release-notes', description: DRAFT.description, editable: true } })
    expect(await readFile(file, 'utf8')).toBe([
      '---',
      'name: release-notes',
      'description: "Write release notes: group changes by area."',
      'metadata:',
      '  owner: docs',
      '---',
      '',
      DRAFT.body,
      '',
    ].join('\n'))
    expect(changes).toEqual([{ kind: 'updated', name: 'release-notes', path: file }])
    expect((await bench.manager.readSkill('release-notes')).draft).toEqual({ ...DRAFT, whenToUse: '' })
  })

  it('refuses a replacement after the file changed and writes nothing', async () => {
    const bench = await benches.create()
    const file = await writeSkill(bench.root, 'release-notes', 'name: release-notes\ndescription: Old')
    const { revision } = await bench.manager.readSkill('release-notes')
    await writeFile(file, '---\nname: release-notes\ndescription: Edited elsewhere\n---\n\nNew.\n')
    const failure = await refusal(() => bench.manager.saveSkill(DRAFT, revision))
    expect(failure.code).toBe('skill-manager/conflict')
    expect(failure.details).toEqual({ name: 'release-notes' })
    expect(await readFile(file, 'utf8')).toContain('Edited elsewhere')
  })

  it('refuses a replacement of a skill that is not editable', async () => {
    const bench = await benches.create()
    await writeSkill(bench.bundled, 'release-notes', 'name: release-notes\ndescription: Shipped')
    const failure = await refusal(() => bench.manager.saveSkill(DRAFT, revisionOf('any text')))
    expect(failure.code).toBe('skill-manager/not-editable')
    expect(failure.message).toContain(join(bench.root, 'release-notes', 'SKILL.md'))
  })

  it('refuses a replacement whose file was deleted after the read', async () => {
    const bench = await benches.create()
    const file = await writeSkill(bench.root, 'release-notes', 'name: release-notes\ndescription: Old')
    const { revision } = await bench.manager.readSkill('release-notes')
    await rm(file)
    expect((await refusal(() => bench.manager.saveSkill(DRAFT, revision))).code).toBe('skill-manager/not-editable')
    await expect(stat(file)).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('reports a saved skill that no provider lists as unlisted', async () => {
    const bench = await benches.create({ filesystem: false })
    const outcome = await bench.manager.saveSkill(DRAFT)
    expect(outcome).toEqual({ kind: 'unlisted', path: join(bench.root, 'release-notes', 'SKILL.md') })
    expect((await refusal(() => bench.manager.readSkill('release-notes'))).code).toBe('skill-manager/not-editable')
  })

  it('logs a failing change listener without undoing the write', async () => {
    const bench = await benches.create()
    const warnings = vi.spyOn(bench.ctx.logger, 'warn')
    bench.ctx.on('skill-manager/changed', () => { throw new Error('listener broke') })
    expect((await bench.manager.saveSkill(DRAFT)).kind).toBe('listed')
    expect(warnings).toHaveBeenCalledWith('skill-manager: a skill-manager/changed listener failed: %s', 'listener broke')
    warnings.mockRestore()
  })

  it('runs writes one at a time', async () => {
    const bench = await benches.create()
    const [first, second] = await Promise.allSettled([bench.manager.saveSkill(DRAFT), bench.manager.saveSkill(DRAFT)])
    expect(first.status).toBe('fulfilled')
    expect(second.status === 'rejected' ? remoteErrorOf(second.reason)?.code : undefined).toBe('skill-manager/name-taken')
  })
})

describe('read', () => {
  it('refuses a name no editable skill has', async () => {
    const bench = await benches.create()
    await writeSkill(bench.bundled, 'bundled-guide', 'name: bundled-guide\ndescription: Shipped')
    for (const name of ['bundled-guide', 'missing', '../escape']) {
      const failure = await refusal(() => bench.manager.readSkill(name))
      expect(failure.code).toBe('skill-manager/not-editable')
      expect(failure.details).toEqual({ name })
    }
  })
})

describe('remove', () => {
  it('deletes an editable skill\'s folder and publishes the change', async () => {
    const bench = await benches.create()
    const file = await writeSkill(bench.root, 'release-notes', 'name: release-notes\ndescription: Old')
    await writeFile(join(bench.root, 'release-notes', 'notes.txt'), 'extra')
    const changes: SkillManagerChange[] = []
    bench.ctx.on('skill-manager/changed', (change) => { changes.push(change) })
    expect((await bench.manager.listSkills()).skills).toHaveLength(1)

    await bench.manager.removeSkill('release-notes')

    await expect(stat(join(bench.root, 'release-notes'))).rejects.toMatchObject({ code: 'ENOENT' })
    expect(changes).toEqual([{ kind: 'removed', name: 'release-notes', path: file }])
    expect((await bench.manager.listSkills()).skills).toEqual([])
  })

  it('refuses a skill that is not editable and deletes nothing', async () => {
    const bench = await benches.create()
    const file = await writeSkill(bench.bundled, 'bundled-guide', 'name: bundled-guide\ndescription: Shipped')
    expect((await refusal(() => bench.manager.removeSkill('bundled-guide'))).code).toBe('skill-manager/not-editable')
    expect(await readFile(file, 'utf8')).toContain('Shipped')
  })
})

describe('watch', () => {
  it('streams the list at subscription and after each catalog change, and ends with its signal', async () => {
    const bench = await benches.create()
    const abort = new AbortController()
    const lists: ManagedSkillList[] = []
    const stream = bench.manager.watchSkills(abort.signal)[Symbol.asyncIterator]()
    const first = await stream.next()
    lists.push(first.value as ManagedSkillList)
    await bench.manager.saveSkill(DRAFT)
    const second = await stream.next()
    lists.push(second.value as ManagedSkillList)
    abort.abort()
    expect(await stream.next()).toEqual({ done: true, value: undefined })
    expect(lists.map(list => list.skills.map(skill => skill.name))).toEqual([[], ['release-notes']])
  })

  it('ends when the plugin is disposed', async () => {
    const bench = await benches.create()
    const stream = bench.manager.watchSkills(new AbortController().signal)[Symbol.asyncIterator]()
    await stream.next()
    const next = stream.next()
    await bench.fiber.dispose()
    expect(await next).toEqual({ done: true, value: undefined })
  })
})
