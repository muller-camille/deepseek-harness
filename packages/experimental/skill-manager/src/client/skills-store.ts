/** The Skills page's state: the skill list the `skillManager` Remote streams, and the outcomes of its reads and writes. */
import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type { RemoteStream } from '@deepseek-ai/dsh-api-gateway/client'
import { createSnapshotStore, type SnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { RemoteFailure } from '@deepseek-ai/dsh-typert-protocol'
import type {
  ManagedSkillList, SkillDocument, SkillDraft, SkillDraftProblem, SkillRevision, SkillSaveOutcome,
} from '../types.ts'

/** Everything the page lists: `idle` until the page first asks, then the stream's latest list. */
export interface SkillsState {
  readonly status: 'idle' | 'loading' | 'ready' | 'error'
  /** The latest list; kept while a failed stream shows its error. */
  readonly list: ManagedSkillList | undefined
}

/** A form problem: a draft problem, or `name-taken` for a new skill whose name a listed skill or folder uses. */
export type SkillFormProblem = SkillDraftProblem | 'name-taken'

/**
 * Why the Host refused or did not answer a read or write: `problems` for a draft the Host refused, `conflict` for a
 * file changed since the form read it, `not-editable` for a skill that is gone or moved, `failed` with the Host's
 * message for a filesystem or registry failure, and `unknown` when the call itself failed, so whether a write happened
 * is not known.
 */
export type SkillFailure =
  | { readonly kind: 'problems'; readonly problems: readonly SkillFormProblem[] }
  | { readonly kind: 'conflict' }
  | { readonly kind: 'not-editable' }
  | { readonly kind: 'failed'; readonly message: string }
  | { readonly kind: 'unknown' }

/** A read's outcome. */
export type SkillReadResult =
  | { readonly kind: 'read'; readonly document: SkillDocument }
  | { readonly kind: 'failed'; readonly failure: SkillFailure }

/** A save's outcome. */
export type SkillSaveResult =
  | { readonly kind: 'saved'; readonly outcome: SkillSaveOutcome }
  | { readonly kind: 'failed'; readonly failure: SkillFailure }

/** A removal's outcome. */
export type SkillRemoveResult =
  | { readonly kind: 'removed' }
  | { readonly kind: 'failed'; readonly failure: SkillFailure }

/** The face the page injects. */
export interface SkillsFace {
  readonly hooks: { readonly skills: SnapshotStore<SkillsState> }
  /** Start following the list when nothing follows it yet. */
  readonly ensure: () => void
  /** Follow the list again after the stream failed. */
  readonly retry: () => void
  /**
   * Read one editable skill for the form.
   * @param name - the skill name.
   * @returns the skill's fields and revision, or why it could not be read.
   */
  readonly read: (name: string) => Promise<SkillReadResult>
  /**
   * Create a skill, or replace the one a read returned.
   * @param draft - the form's values.
   * @param revision - the revision the read returned, for a replacement.
   * @returns whether the list shows the saved skill, or why the save was refused.
   */
  readonly save: (draft: SkillDraft, revision?: SkillRevision) => Promise<SkillSaveResult>
  /**
   * Remove an editable skill.
   * @param name - the skill name.
   * @returns the removal, or why it was refused.
   */
  readonly remove: (name: string) => Promise<SkillRemoveResult>
}

const INITIAL: SkillsState = { status: 'idle', list: undefined }

/**
 * Map a Remote refusal onto the page's failure kinds; a code this package does not declare is a carrier or Gateway
 * failure, after which the outcome of the call is not known.
 * @param error - the refusal of one call.
 * @returns the failure the page reports.
 */
export function skillFailure(error: RemoteFailure): SkillFailure {
  switch (error.code) {
    case 'skill-manager/invalid': return { kind: 'problems', problems: error.details.problems }
    case 'skill-manager/name-taken': return { kind: 'problems', problems: ['name-taken'] }
    case 'skill-manager/conflict': return { kind: 'conflict' }
    case 'skill-manager/not-editable': return { kind: 'not-editable' }
    case 'skill-manager/failed': return { kind: 'failed', message: error.message }
    // Gateway and carrier codes, and codes other packages merge into the map.
    default: return { kind: 'unknown' }
  }
}

/**
 * Follows the skill list through the `skillManager` Remote's stream once the page first asks, and sends each read and
 * write as one call. The Host lists again after every change of the skill catalog, including its own writes, so a
 * write shows without a separate read. A stream that fails stays closed until `retry`.
 */
export class SkillsController {
  /** The page's state. */
  readonly store: SnapshotStore<SkillsState> = createSnapshotStore<SkillsState>(INITIAL)
  private stream: RemoteStream<ManagedSkillList> | undefined
  private following: Promise<void> | undefined

  /** @param ctx - the browser context with the `skillManager` Remote. */
  constructor(private readonly ctx: ClientContext) {}

  /**
   * Close the stream.
   * @returns once the stream's consumer has stopped.
   */
  async dispose(): Promise<void> {
    await this.stream?.dispose()
    await this.following
  }

  /**
   * Bind the page's actions.
   * @returns the face the page injects.
   */
  face(): SkillsFace {
    return {
      hooks: { skills: this.store },
      ensure: () => { if (this.state().status === 'idle') this.follow() },
      retry: () => { if (this.state().status === 'error') this.follow() },
      read: async (name) => {
        const answer = await this.ctx.remote.skillManager.readSkill(name)
        return answer.ok ? { kind: 'read', document: answer.value } : { kind: 'failed', failure: skillFailure(answer.error) }
      },
      save: async (draft, revision) => {
        const answer = await this.ctx.remote.skillManager.saveSkill(draft, revision)
        return answer.ok ? { kind: 'saved', outcome: answer.value } : { kind: 'failed', failure: skillFailure(answer.error) }
      },
      remove: async (name) => {
        const answer = await this.ctx.remote.skillManager.removeSkill(name)
        return answer.ok ? { kind: 'removed' } : { kind: 'failed', failure: skillFailure(answer.error) }
      },
    }
  }

  private state(): SkillsState {
    return this.store.getSnapshot()
  }

  /** Open a stream and show each list it delivers; a stream that failed cannot be consumed again, so `retry` opens another. */
  private follow(): void {
    const stream = this.ctx.remote.$stream<ManagedSkillList>({
      name: 'Skills',
      open: signal => this.ctx.remote.skillManager.watchSkills(signal),
      ended: () => /* plain-error: observe() shows any stream failure as the error state and logs it; nothing reads a code. */ new Error('Skills stream ended'),
    })
    this.stream = stream
    this.store.set({ ...this.state(), status: 'loading' })
    this.following = this.observe(stream)
  }

  private async observe(stream: RemoteStream<ManagedSkillList>): Promise<void> {
    try {
      for await (const item of stream) {
        this.store.set({ status: 'ready', list: item.value })
        item.accept()
      }
    } catch (error) {
      // Disposal ends the stream without an error, so every caught failure is a live stream failure.
      this.store.set({ ...this.state(), status: 'error' })
      this.ctx.logger.warn('skills stream failed: %s', error)
    }
  }
}
