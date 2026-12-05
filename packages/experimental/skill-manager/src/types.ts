/** Values that cross the `skillManager` Remote, shared by the Host service and the Skills page, and its Remote failures. */
import type { Branded } from '@deepseek-ai/dsh-brand'

/** The fields of one skill that the Skills page edits; a save writes them as the skill's `SKILL.md`. */
export interface SkillDraft {
  /** Kebab-case skill name, also the name of the skill's folder under the managed root. */
  readonly name: string
  /** Routing description the model reads in its skill catalog; required. */
  readonly description: string
  /** Optional extra routing guidance; empty for none. */
  readonly whenToUse: string
  /** Markdown instructions after the frontmatter. */
  readonly body: string
  /** Whether a person can invoke the skill as `/name`. */
  readonly userInvocable: boolean
  /** Whether the skill catalog offers the skill to the model. */
  readonly modelInvocable: boolean
}

/**
 * Why a draft cannot be saved: `name-missing` for an empty name, `name-invalid` for a name that is not lowercase
 * kebab-case (letters, digits, and single hyphens between them), `description-missing` for an empty description.
 */
export type SkillDraftProblem = 'name-missing' | 'name-invalid' | 'description-missing'

/** Digest of one `SKILL.md` text as a read returned it; an update names it so a file changed since then is not overwritten. */
export type SkillRevision = Branded<'SkillManagerSkillRevision'>

/** One skill the global skill registry resolves for the Host's default working directory. */
export interface ManagedSkill {
  readonly name: string
  readonly description: string
  readonly whenToUse?: string | undefined
  /**
   * The registry's `SkillSource` of the winning skill: `user-dsh`, `user-agents`, `project-dsh`, `project-agents`,
   * `custom`, `bundled`, `runtime`, or a source another provider names.
   */
  readonly source: string
  /** Absolute instruction file path, absent for a skill without a file. */
  readonly path?: string | undefined
  /** Whether a person can invoke the skill as `/name`. */
  readonly userInvocable: boolean
  /** Whether the skill catalog offers the skill to the model. */
  readonly modelInvocable: boolean
  /** Whether the file is `<managed root>/<name>/SKILL.md`, so the Skills page can edit and remove it. */
  readonly editable: boolean
}

/** The skills the Skills page lists. */
export interface ManagedSkillList {
  /** Absolute managed root where new skills are written. */
  readonly root: string
  /** Whether every skill provider answered; when false, some skills may be missing until the next read. */
  readonly complete: boolean
  /** Winning skills sorted by name. */
  readonly skills: readonly ManagedSkill[]
}

/** One editable skill as the form edits it. */
export interface SkillDocument {
  readonly draft: SkillDraft
  /** Revision of the text the draft was read from. */
  readonly revision: SkillRevision
  /** Absolute path of the skill's `SKILL.md`. */
  readonly path: string
}

/**
 * Whether the skill registry lists a saved skill from the file the save wrote: `listed` with the listed skill, or
 * `unlisted` with the written path when no skill provider reads the managed root or the registry could not be read.
 */
export type SkillSaveOutcome =
  | { readonly kind: 'listed'; readonly skill: ManagedSkill }
  | { readonly kind: 'unlisted'; readonly path: string }

/** One write of the skill manager: the skill it created, replaced, or removed, and the path of its `SKILL.md`. */
export interface SkillManagerChange {
  readonly kind: 'created' | 'updated' | 'removed'
  readonly name: string
  readonly path: string
}

/** The operation a `skill-manager/failed` refusal stopped. */
export type SkillManagerOperation = 'list' | 'read' | 'save' | 'remove'

declare module '@deepseek-ai/dsh-typert-protocol' {
  interface RemoteErrorDetailsMap {
    /** The draft cannot be saved; `problems` lists every reason, and nothing was written. */
    'skill-manager/invalid': { readonly name: string; readonly problems: readonly SkillDraftProblem[] }
    /** A new skill's name is already used by a listed skill or by an entry of the managed root; nothing was written. */
    'skill-manager/name-taken': { readonly name: string }
    /** No listed skill has the name, or its file is not `<managed root>/<name>/SKILL.md`; nothing was changed. */
    'skill-manager/not-editable': { readonly name: string }
    /** The skill's file changed after the revision the update names; the caller reads the skill again. */
    'skill-manager/conflict': { readonly name: string }
    /** A filesystem or registry operation failed; the message names the cause, and `name` the skill when there is one. */
    'skill-manager/failed': { readonly operation: SkillManagerOperation; readonly name?: string | undefined }
  }
}
