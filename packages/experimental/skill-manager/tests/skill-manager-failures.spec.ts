/** The `skillManager` service's failures: a failing registry, a failing file write, and a failing cleanup. */
import { mkdir, mkdtemp, readdir, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import type {
  SkillCandidate, SkillDefinition, SkillProvider, SkillProviderControl, SkillSummary, SkillViewOptions,
} from '@deepseek-ai/dsh-skill'
import { remoteErrorOf, type RemoteFailure } from '@deepseek-ai/dsh-typert-protocol'
import SkillManager from '../src/index.ts'
import { revisionOf } from '../src/skill-file.ts'
import type { SkillDraft } from '../src/types.ts'

const controls = vi.hoisted(() => ({
  write: undefined as ((path: string) => Promise<void>) | undefined,
  rm: undefined as ((path: string) => Promise<void>) | undefined,
}))

vi.mock('@deepseek-ai/dsh-atomic-write', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@deepseek-ai/dsh-atomic-write')>()
  return {
    ...actual,
    writeFileAtomic: (...args: Parameters<typeof actual.writeFileAtomic>) =>
      controls.write === undefined ? actual.writeFileAtomic(...args) : controls.write(args[0]),
  }
})

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>()
  return {
    ...actual,
    rm: (...args: Parameters<typeof actual.rm>) =>
      controls.rm === undefined ? actual.rm(...args) : controls.rm(String(args[0])),
  }
})

const DRAFT: SkillDraft = {
  name: 'release-notes', description: 'Write release notes', whenToUse: '', body: 'Steps.', userInvocable: true, modelInvocable: true,
}

const folders: string[] = []
const contexts: Context[] = []
afterEach(async () => {
  controls.write = undefined
  controls.rm = undefined
  for (const ctx of contexts.splice(0)) await ctx.fiber.dispose()
  for (const folder of folders.splice(0)) await rm(folder, { recursive: true, force: true })
})

/** A registry double: the snapshot and lookup a test scripts, and the provider the service registers. */
interface RegistryDouble {
  snapshot: (options?: SkillViewOptions) => Promise<{ skills: SkillSummary[]; complete: boolean }>
  get: (name: string, options?: SkillViewOptions) => Promise<SkillDefinition | undefined>
  readonly invalidate: () => void
  provider?: SkillProvider
}

/**
 * Compose the skill manager over a registry double.
 * @param script - the double's scripted answers for the managed root.
 * @returns the Context, the service, its managed root, and the double.
 */
async function bench(script: (root: string) => Partial<Pick<RegistryDouble, 'snapshot' | 'get'>> = () => ({})) {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'dsh-skill-manager-failures-')))
  folders.push(base)
  const root = join(base, 'skills')
  const registry = script(root)
  const double: RegistryDouble = {
    snapshot: registry.snapshot ?? (() => Promise.resolve({ skills: [], complete: true })),
    get: registry.get ?? (() => Promise.resolve(undefined)),
    invalidate: vi.fn(),
  }
  const ctx = new Context()
  contexts.push(ctx)
  ctx.provide('skills', {
    registerProvider: (create: (control: SkillProviderControl) => SkillProvider) => {
      double.provider = create({ signal: new AbortController().signal, invalidate: double.invalidate })
      return () => {}
    },
    snapshot: (options?: SkillViewOptions) => double.snapshot(options),
    get: (name: string, options?: SkillViewOptions) => double.get(name, options),
  } as never)
  ctx.provide('workingDirectory', { defaultDirectory: base } as never)
  await ctx.plugin(SkillManager, { root })
  return { ctx, manager: ctx.skillManager, root, double }
}

/** A definition the double returns for a file under the managed root. */
function definition(root: string, name: string): SkillDefinition {
  return {
    name, description: 'Listed', source: 'user-dsh', provider: 'filesystem', path: join(root, name, 'SKILL.md'),
    invocation: { userInvocable: true, modelInvocable: true }, content: 'Body.',
  }
}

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

describe('registry failures', () => {
  it('registers a provider that contributes no skill and only carries the invalidation', async () => {
    const { double } = await bench()
    expect(double.provider?.name).toBe('skill-manager')
    expect(await double.provider?.list({})).toEqual([])
    const candidate: SkillCandidate = {
      name: 'anything', description: 'Any', source: 'runtime', provider: 'skill-manager',
      invocation: { userInvocable: true, modelInvocable: true }, rank: 0, locator: undefined,
    }
    expect(await double.provider?.get(candidate, {})).toBeUndefined()
  })

  it('lists a skill without a file as not editable', async () => {
    const { manager, root } = await bench(() => ({
      snapshot: () => Promise.resolve({
        skills: [{
          name: 'runtime-guide', description: 'From a plugin', source: 'runtime', provider: 'runtime',
          invocation: { userInvocable: false, modelInvocable: true },
        }],
        complete: false,
      }),
    }))
    expect(await manager.listSkills()).toEqual({
      root, complete: false,
      skills: [{
        name: 'runtime-guide', description: 'From a plugin', source: 'runtime', userInvocable: false, modelInvocable: true,
        editable: false,
      }],
    })
  })

  it('fails a list, a stream, and a new skill\'s name check when the registry cannot be read', async () => {
    const { manager } = await bench(() => ({ snapshot: () => Promise.reject(new Error('registry offline')) }))
    const list = await refusal(() => manager.listSkills())
    expect(list.code).toBe('skill-manager/failed')
    expect(list.details).toEqual({ operation: 'list' })
    expect(list.message).toBe('could not list the skills: registry offline')
    const stream = manager.watchSkills(new AbortController().signal)[Symbol.asyncIterator]()
    expect((await refusal(() => stream.next())).code).toBe('skill-manager/failed')
    const save = await refusal(() => manager.saveSkill(DRAFT))
    expect(save.details).toEqual({ operation: 'save', name: 'release-notes' })
  })

  it('fails a read, a replacement, and a removal when the registry cannot look the skill up', async () => {
    // A thrown non-Error value is reported through its string form.
    // oxlint-disable-next-line typescript/prefer-promise-reject-errors -- the case under test is a non-Error rejection.
    const { manager } = await bench(() => ({ get: () => Promise.reject('lookup offline') }))
    for (const [operation, call] of [
      ['read', () => manager.readSkill('release-notes')],
      ['save', () => manager.saveSkill(DRAFT, revisionOf(''))],
      ['remove', () => manager.removeSkill('release-notes')],
    ] as const) {
      const failure = await refusal(call)
      expect(failure.details).toEqual({ operation, name: 'release-notes' })
      expect(failure.message).toBe(`could not ${operation} skill "release-notes": lookup offline`)
    }
  })

  it('reports a saved skill as unlisted, with a warning, when the registry cannot be read after the write', async () => {
    let reads = 0
    const { ctx, manager, root } = await bench(() => ({
      snapshot: () => {
        reads += 1
        return reads === 1 ? Promise.resolve({ skills: [], complete: true }) : Promise.reject(new Error('registry offline'))
      },
    }))
    const warnings = vi.spyOn(ctx.logger, 'warn')
    expect(await manager.saveSkill(DRAFT)).toEqual({ kind: 'unlisted', path: join(root, 'release-notes', 'SKILL.md') })
    expect(warnings).toHaveBeenCalledWith(
      'skill-manager: skill "%s" was saved but the skills could not be listed: %s', 'release-notes', 'registry offline')
    warnings.mockRestore()
  })
})

describe('registry view', () => {
  it('reads the default working directory in the default agent preset\'s scope and releases the lease', async () => {
    const views: SkillViewOptions[] = []
    const { ctx, manager, root } = await bench(folder => ({
      snapshot: (options) => {
        views.push(options!)
        return Promise.resolve({ skills: [], complete: true })
      },
      get: (name, options) => {
        views.push(options!)
        return Promise.resolve(definition(folder, name))
      },
    }))
    const released = vi.fn()
    const acquireScope = vi.fn(() => Promise.resolve({ key: 'preset-scope', [Symbol.asyncDispose]: async () => { released() } }))
    ctx.provide('agentPresets', { acquireScope } as never)
    await mkdir(join(root, 'release-notes'), { recursive: true })
    await writeFile(join(root, 'release-notes', 'SKILL.md'), '---\nname: release-notes\ndescription: Old\n---\n')
    await manager.listSkills()
    await manager.readSkill('release-notes')
    const cwd = ctx.get('workingDirectory')!.defaultDirectory
    expect(views).toEqual([{ cwd, scope: 'preset-scope' }, { cwd, scope: 'preset-scope' }])
    expect(acquireScope).toHaveBeenCalledWith()
    expect(released).toHaveBeenCalledTimes(2)
  })

  it('reads the global layer of the default working directory without agent presets', async () => {
    const views: SkillViewOptions[] = []
    const { ctx, manager } = await bench(() => ({
      snapshot: (options) => {
        views.push(options!)
        return Promise.resolve({ skills: [], complete: true })
      },
    }))
    await manager.listSkills()
    expect(views).toEqual([{ cwd: ctx.get('workingDirectory')!.defaultDirectory }])
  })
})

describe('file failures', () => {
  it('fails a read, a replacement, and a removal whose file or folder is missing', async () => {
    const { manager } = await bench(folder => ({ get: name => Promise.resolve(definition(folder, name)) }))
    expect((await refusal(() => manager.readSkill('release-notes'))).details).toEqual({ operation: 'read', name: 'release-notes' })
    expect((await refusal(() => manager.saveSkill(DRAFT, revisionOf('')))).details).toEqual({ operation: 'save', name: 'release-notes' })
    expect((await refusal(() => manager.removeSkill('release-notes'))).details).toEqual({ operation: 'remove', name: 'release-notes' })
  })

  it('removes the new folder when the file write fails', async () => {
    const { manager, root } = await bench()
    controls.write = () => Promise.reject(new Error('disk full'))
    const failure = await refusal(() => manager.saveSkill(DRAFT))
    expect(failure.message).toBe('could not save skill "release-notes": disk full')
    expect(await readdir(root)).toEqual([])
  })

  it('names the folder a failed cleanup leaves behind', async () => {
    const { manager, root } = await bench()
    controls.write = () => Promise.reject(new Error('disk full'))
    controls.rm = () => Promise.reject(new Error('busy'))
    const failure = await refusal(() => manager.saveSkill(DRAFT))
    const folder = join(root, 'release-notes')
    expect(failure.message).toBe(
      `could not save skill "release-notes": disk full; the folder ${folder} remains and keeps the name taken until it is removed: busy`)
    controls.rm = undefined
    expect(await readdir(root)).toEqual(['release-notes'])
  })

  it('fails a replacement whose write fails and keeps the file', async () => {
    const { manager, root } = await bench(folder => ({ get: name => Promise.resolve(definition(folder, name)) }))
    await mkdir(join(root, 'release-notes'), { recursive: true })
    await writeFile(join(root, 'release-notes', 'SKILL.md'), '---\nname: release-notes\ndescription: Old\n---\n')
    const { revision } = await manager.readSkill('release-notes')
    controls.write = () => Promise.reject(new Error('disk full'))
    const failure = await refusal(() => manager.saveSkill(DRAFT, revision))
    expect(failure.message).toBe('could not save skill "release-notes": disk full')
  })

  it('fails a replacement whose file has no frontmatter mapping', async () => {
    const { manager, root } = await bench(folder => ({ get: name => Promise.resolve(definition(folder, name)) }))
    await mkdir(join(root, 'release-notes'), { recursive: true })
    await writeFile(join(root, 'release-notes', 'SKILL.md'), 'No frontmatter.\n')
    const { revision } = await manager.readSkill('release-notes')
    const failure = await refusal(() => manager.saveSkill(DRAFT, revision))
    expect(failure.message).toBe('could not save skill "release-notes": the skill file has no YAML frontmatter between "---" lines')
  })
})
