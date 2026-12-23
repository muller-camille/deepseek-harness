/**
 * Host half of the skill manager: the `skillManager` service and Remote. It lists every skill the global skill
 * registry resolves for the Host's default working directory, and creates, replaces, and removes the skills whose
 * file is `<managed root>/<name>/SKILL.md`. The managed root defaults to the user skill root that the filesystem skill
 * provider reads, `$DSH_HOME/skills`, so a saved skill reaches Sessions through the existing skill catalog.
 *
 * @module @deepseek-ai/dsh-skill-manager
 */
import { mkdir, readFile, realpath, rm } from 'node:fs/promises'
import { join } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import type Schema from '@deepseek-ai/schemastery'
import { writeFileAtomic } from '@deepseek-ai/dsh-atomic-write'
import type { SkillDefinition, SkillSummary, SkillViewOptions } from '@deepseek-ai/dsh-skill'
import { Remote, RemoteError, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import type {} from '@deepseek-ai/dsh-working-directory'
import type {} from '@deepseek-ai/dsh-agent-preset-registry'
import { normalizeSkillDraft, skillDraftProblems } from './draft.ts'
import { resolveManagedRoot } from './root.ts'
import { renderSkillFile, revisionOf } from './skill-file.ts'
import type {
  ManagedSkill, ManagedSkillList, SkillDocument, SkillDraft, SkillManagerChange, SkillManagerOperation, SkillRevision,
  SkillSaveOutcome,
} from './types.ts'

export type * from './types.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Lists the resolved skills and writes the skills of the managed root. */
    skillManager: SkillManager
  }

  interface Events {
    /**
     * The skill manager created, replaced, or removed a skill's file. The skill registry's catalog was invalidated
     * before the event, so a catalog read in a listener sees the change. Listener failures are logged and cannot undo
     * the write.
     * @mode emit
     * @param change - the skill, what happened to it, and its `SKILL.md` path.
     */
    'skill-manager/changed'(change: SkillManagerChange): void
  }
}

/** The skill manager's configuration. */
export interface Config {
  /** Folder that holds the skills the Skills page writes; `~` expands to the home folder. @default '$DSH_HOME/skills' */
  readonly root?: string
}

/** Validate the skill manager's configuration. */
const ConfigSchema: Schema<Config> = z.object({
  root: z.string().min(1),
})

/** Name of the provider registration that holds the registry's invalidation control; it contributes no skill. */
const INVALIDATION_PROVIDER = 'skill-manager'

/** Mode of a written `SKILL.md`. */
const FILE_MODE = 0o644

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function failed(operation: SkillManagerOperation, name: string | undefined, error: unknown): RemoteError<'skill-manager/failed'> {
  const subject = name === undefined ? 'the skills' : `skill "${name}"`
  return new RemoteError('skill-manager/failed', `could not ${operation} ${subject}: ${messageOf(error)}`, {
    operation, ...name === undefined ? {} : { name },
  }, { cause: error })
}

function notEditable(name: string, root: string): RemoteError<'skill-manager/not-editable'> {
  return new RemoteError('skill-manager/not-editable',
    `skill "${name}" cannot be changed here: no listed skill has this name, or its file is not ${join(root, name, 'SKILL.md')}`,
    { name })
}

/** The path itself when it does not resolve, such as a managed root that does not exist yet. */
async function realpathOrSelf(path: string): Promise<string> {
  try {
    return await realpath(path)
  } catch (_absent) {
    // A path that does not resolve cannot be an existing skill file, so it compares as written.
    return path
  }
}

/** One editable skill: its loaded definition and the path of its `SKILL.md` under the managed root. */
interface EditableSkill {
  readonly definition: SkillDefinition
  readonly file: string
}

/**
 * Lists the skills the global skill registry resolves for the Host's default working directory and writes the skills
 * of the managed root. Writes run one at a time. After each write the service invalidates the registry's catalog, so
 * the next list and every Session's next catalog read see the change, then emits `skill-manager/changed`.
 */
export class SkillManager extends TypertRemoteService {
  static inject = ['skills', 'workingDirectory']
  static Config: Schema<Config> = ConfigSchema

  /** Absolute managed root. */
  readonly root: string
  /** A service method's `this.ctx` is the caller's context, so the methods reach the other services through this one. */
  private readonly host: Context
  /** Assigned by `registerProvider`, which calls the provider factory before it returns. */
  private invalidate!: () => void
  private readonly watchers = new Set<() => void>()
  private readonly lifetime = new AbortController()
  private tail: Promise<unknown> = Promise.resolve()

  /**
   * @param ctx - the Host plugin context.
   * @param config - the plugin configuration.
   */
  constructor(ctx: Context, config: Config = {}) {
    super(ctx, 'skillManager')
    this.host = ctx
    this.root = resolveManagedRoot(config)
    ctx.skills.registerProvider((control) => {
      this.invalidate = control.invalidate
      return { name: INVALIDATION_PROVIDER, list: () => Promise.resolve([]), get: () => Promise.resolve(undefined) }
    })
    ctx.on('skills/change', () => { this.wake() })
    ctx.effect(() => () => { this.lifetime.abort() }, 'skill-manager: catalog streams')
  }

  /**
   * List every skill the global skill registry resolves for the Host's default working directory, including skills
   * that only the model or only a person can invoke.
   * @returns the managed root and the winning skills sorted by name.
   * @throws RemoteError `skill-manager/failed` when the registry cannot be read.
   */
  @Remote
  async listSkills(): Promise<ManagedSkillList> {
    try {
      return await this.catalog()
    } catch (error) {
      throw failed('list', undefined, error)
    }
  }

  /**
   * Stream the list once at subscription and again after each change of the skill registry's catalog, including the
   * writes of this service and the file changes the filesystem skill provider observes.
   * @param signal - ends the stream.
   * @returns each list.
   * @throws RemoteError `skill-manager/failed` when the registry cannot be read; the stream ends there.
   */
  @Remote({ mode: 'stream' })
  async* watchSkills(signal: AbortSignal): AsyncIterable<ManagedSkillList> {
    for await (const _tick of this.ticks(signal)) yield await this.listSkills()
  }

  /**
   * Read one editable skill as the form edits it.
   * @param name - the skill name.
   * @returns the skill's fields, the revision of its file, and its path.
   * @throws RemoteError `skill-manager/not-editable` when the skill is not editable, or `skill-manager/failed` when
   *   its file cannot be read.
   */
  @Remote
  async readSkill(name: string): Promise<SkillDocument> {
    const { definition, file } = await this.editable(name, 'read')
    let text: string
    try {
      text = await readFile(file, 'utf8')
    } catch (error) {
      throw failed('read', name, error)
    }
    return {
      draft: {
        name,
        description: definition.description,
        whenToUse: definition.whenToUse ?? '',
        body: definition.content,
        userInvocable: definition.invocation.userInvocable,
        modelInvocable: definition.invocation.modelInvocable,
      },
      revision: revisionOf(text),
      path: file,
    }
  }

  /**
   * Create a skill, or replace an editable one, as `<managed root>/<name>/SKILL.md`. Without a revision the save
   * creates a skill whose name no listed skill and no entry of the managed root uses. With one it replaces the
   * editable skill of the draft's name when its file still has that revision, keeping the frontmatter keys the draft
   * does not own. A refused save writes nothing.
   * @param draft - the form's values; text fields are trimmed before validation.
   * @param revision - the revision a read returned, for a replacement.
   * @returns whether the registry lists the saved skill from the written file.
   * @throws RemoteError `skill-manager/invalid` for a draft with problems, `skill-manager/name-taken` for a new skill
   *   whose name is used, `skill-manager/not-editable` for a replacement of a skill that is not editable,
   *   `skill-manager/conflict` when the file changed after the revision, or `skill-manager/failed` when the write fails.
   */
  @Remote
  saveSkill(draft: SkillDraft, revision?: SkillRevision): Promise<SkillSaveOutcome> {
    return this.serial(async () => {
      const normal = normalizeSkillDraft(draft)
      const problems = skillDraftProblems(normal)
      if (problems.length > 0) {
        throw new RemoteError('skill-manager/invalid', `the skill cannot be saved: ${problems.join(', ')}`,
          { name: normal.name, problems })
      }
      const file = revision === undefined ? await this.create(normal) : await this.replace(normal, revision)
      this.committed({ kind: revision === undefined ? 'created' : 'updated', name: normal.name, path: file })
      return await this.outcome(normal.name, file)
    })
  }

  /**
   * Remove an editable skill's folder with every file in it.
   * @param name - the skill name.
   * @throws RemoteError `skill-manager/not-editable` when the skill is not editable, or `skill-manager/failed` when
   *   the folder cannot be removed.
   */
  @Remote
  removeSkill(name: string): Promise<void> {
    return this.serial(async () => {
      const { file } = await this.editable(name, 'remove')
      try {
        await rm(join(this.root, name), { recursive: true })
      } catch (error) {
        throw failed('remove', name, error)
      }
      this.committed({ kind: 'removed', name, path: file })
    })
  }

  /**
   * Run one registry read for the default working directory in the default agent preset's view, which is the catalog a
   * new conversation reads; compositions without agent presets read the global layer.
   * @param read - the registry read.
   * @returns what the read returns.
   */
  private async inDefaultView<T>(read: (options: SkillViewOptions) => Promise<T>): Promise<T> {
    const cwd = this.host.workingDirectory.defaultDirectory
    const presets = this.host.get('agentPresets')
    if (presets === undefined) return read({ cwd })
    await using lease = await presets.acquireScope()
    return await read({ cwd, scope: lease.key })
  }

  /** Read the default view of the registry and mark the skills whose file lies in the managed root. */
  private async catalog(): Promise<ManagedSkillList> {
    const snapshot = await this.inDefaultView(options => this.host.skills.snapshot(options))
    const root = await realpathOrSelf(this.root)
    const skills = await Promise.all(snapshot.skills.map(async skill => managed(skill, await this.isManaged(skill, root))))
    return { root: this.root, complete: snapshot.complete, skills }
  }

  /** Whether a skill's file, with every link resolved, is `<managed root>/<name>/SKILL.md`. */
  private async isManaged(skill: Pick<SkillSummary, 'name' | 'path'>, root: string): Promise<boolean> {
    return skill.path !== undefined && await realpathOrSelf(skill.path) === join(root, skill.name, 'SKILL.md')
  }

  /** Load the winning skill of a name and refuse one whose file is not under the managed root. */
  private async editable(name: string, operation: SkillManagerOperation): Promise<EditableSkill> {
    let definition: SkillDefinition | undefined
    let root: string
    try {
      definition = await this.inDefaultView(options => this.host.skills.get(name, options))
      root = await realpathOrSelf(this.root)
    } catch (error) {
      throw failed(operation, name, error)
    }
    if (definition === undefined || !await this.isManaged(definition, root)) throw notEditable(name, this.root)
    return { definition, file: join(this.root, name, 'SKILL.md') }
  }

  /**
   * Write a new skill's folder and file. When the file write fails, the folder the write created is removed again;
   * a folder that cannot be removed is named in the failure, since it keeps the name taken.
   */
  private async create(draft: SkillDraft): Promise<string> {
    const taken = (): RemoteError<'skill-manager/name-taken'> => new RemoteError('skill-manager/name-taken',
      `a skill named "${draft.name}" already exists; choose another name or edit that skill`, { name: draft.name })
    let listed: ManagedSkillList
    try {
      listed = await this.catalog()
    } catch (error) {
      throw failed('save', draft.name, error)
    }
    if (listed.skills.some(skill => skill.name === draft.name)) throw taken()
    const folder = join(this.root, draft.name)
    const file = join(folder, 'SKILL.md')
    try {
      await mkdir(this.root, { recursive: true })
    } catch (error) {
      throw failed('save', draft.name, error)
    }
    try {
      await mkdir(folder)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw taken()
      throw failed('save', draft.name, error)
    }
    try {
      await writeFileAtomic(file, renderSkillFile(draft), { mode: FILE_MODE })
    } catch (error) {
      try {
        await rm(folder, { recursive: true, force: true })
      } catch (cleanup) {
        throw failed('save', draft.name, /* plain-error: the cause of the skill-manager/failed RemoteError, which carries the code. */ new Error(
          `${messageOf(error)}; the folder ${folder} remains and keeps the name taken until it is removed: ${messageOf(cleanup)}`,
          { cause: error },
        ))
      }
      throw failed('save', draft.name, error)
    }
    return file
  }

  /** Replace an editable skill's file when it still has the revision the caller read. */
  private async replace(draft: SkillDraft, revision: SkillRevision): Promise<string> {
    const { file } = await this.editable(draft.name, 'save')
    let current: string
    try {
      current = await readFile(file, 'utf8')
    } catch (error) {
      throw failed('save', draft.name, error)
    }
    if (revisionOf(current) !== revision) {
      throw new RemoteError('skill-manager/conflict',
        `skill "${draft.name}" changed after it was read; read it again before saving`, { name: draft.name })
    }
    try {
      await writeFileAtomic(file, renderSkillFile(draft, current), { mode: FILE_MODE })
    } catch (error) {
      throw failed('save', draft.name, error)
    }
    return file
  }

  /** Whether the registry lists the saved skill from its file; a registry that cannot be read leaves it unlisted. */
  private async outcome(name: string, file: string): Promise<SkillSaveOutcome> {
    let listed: ManagedSkillList
    try {
      listed = await this.catalog()
    } catch (error) {
      this.host.logger.warn('skill-manager: skill "%s" was saved but the skills could not be listed: %s', name, messageOf(error))
      return { kind: 'unlisted', path: file }
    }
    const skill = listed.skills.find(entry => entry.name === name && entry.editable)
    return skill === undefined ? { kind: 'unlisted', path: file } : { kind: 'listed', skill }
  }

  /** Publish a committed write: invalidate the registry's catalog, then notify listeners with failures contained. */
  private committed(change: SkillManagerChange): void {
    this.invalidate()
    for (const listener of this.host.events.dispatch('emit', ['skill-manager/changed', change])) {
      try {
        listener(change)
      } catch (error) {
        this.host.logger.warn('skill-manager: a skill-manager/changed listener failed: %s', messageOf(error))
      }
    }
  }

  /** Run one write after every earlier one, so each reads the files the one before it left. */
  private serial<T>(run: () => Promise<T>): Promise<T> {
    const next = this.tail.then(run)
    this.tail = next.then(() => undefined, () => undefined)
    return next
  }

  /** Wake every stream of this service. */
  private wake(): void {
    for (const notify of this.watchers) notify()
  }

  // The coalescing wake loop matches client-ui-connectors' Host service; sharing it would add a reviewed Host
  // dependency export, which scripts/package-dependency-policy.ts reserves for human review.
  /* jscpd:ignore-start */
  /** Yield once at subscription, then once after each wake; wakes that arrive before the consumer returns make one tick. */
  private async* ticks(signal: AbortSignal): AsyncGenerator<void> {
    const ended = AbortSignal.any([signal, this.lifetime.signal])
    let next = Promise.withResolvers<void>()
    const notify = (): void => { next.resolve() }
    this.watchers.add(notify)
    ended.addEventListener('abort', notify, { once: true })
    try {
      while (!ended.aborted) {
        yield
        await next.promise
        next = Promise.withResolvers<void>()
      }
    } finally {
      this.watchers.delete(notify)
      ended.removeEventListener('abort', notify)
    }
  }
  /* jscpd:ignore-end */
}

/** Project one registry summary onto the Remote's list entry. */
function managed(skill: SkillSummary, editable: boolean): ManagedSkill {
  return {
    name: skill.name,
    description: skill.description,
    ...skill.whenToUse === undefined ? {} : { whenToUse: skill.whenToUse },
    source: skill.source,
    ...skill.path === undefined ? {} : { path: skill.path },
    userInvocable: skill.invocation.userInvocable,
    modelInvocable: skill.invocation.modelInvocable,
    editable,
  }
}

export default SkillManager
