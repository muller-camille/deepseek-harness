/** Normalization and validation of a skill draft, shared by the Host save and the browser form. */
import type { SkillDraft, SkillDraftProblem } from './types.ts'

/** The skill-name grammar of `isSkillName` in `@deepseek-ai/dsh-skill`, which the Host save also checks. */
const SKILL_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/**
 * Trim every text field the way the filesystem skill provider reads it back: the name, description, and guidance
 * lose surrounding whitespace, and the body loses leading and trailing blank lines and spaces.
 * @param draft - the form's values.
 * @returns the draft a save writes.
 */
export function normalizeSkillDraft(draft: SkillDraft): SkillDraft {
  return {
    name: draft.name.trim(),
    description: draft.description.trim(),
    whenToUse: draft.whenToUse.trim(),
    body: draft.body.trim(),
    userInvocable: draft.userInvocable,
    modelInvocable: draft.modelInvocable,
  }
}

/**
 * List why a normalized draft cannot be saved.
 * @param draft - a draft returned by {@link normalizeSkillDraft}.
 * @returns every problem, empty for a draft a save accepts.
 */
export function skillDraftProblems(draft: SkillDraft): SkillDraftProblem[] {
  const problems: SkillDraftProblem[] = []
  if (draft.name === '') problems.push('name-missing')
  else if (!SKILL_NAME.test(draft.name)) problems.push('name-invalid')
  if (draft.description === '') problems.push('description-missing')
  return problems
}

/**
 * The draft of a new skill: empty fields, and both invocation switches on, as for a `SKILL.md` without them.
 * @returns a fresh draft.
 */
export function emptySkillDraft(): SkillDraft {
  return { name: '', description: '', whenToUse: '', body: '', userInvocable: true, modelInvocable: true }
}
