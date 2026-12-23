/** The text of a `SKILL.md` the skill manager writes, and the revision that names one text. */
import { createHash } from 'node:crypto'
import { Document, isMap, parseDocument } from 'yaml'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { SkillDraft, SkillRevision } from './types.ts'

/** The frontmatter keys a draft owns; a replacement keeps every other key of the previous frontmatter. */
const NAME = 'name'
const DESCRIPTION = 'description'
const WHEN_TO_USE = 'whenToUse'
const USER_INVOCABLE = 'user-invocable'
const DISABLE_MODEL_INVOCATION = 'disable-model-invocation'

/**
 * Name one `SKILL.md` text.
 * @param text - the complete file text.
 * @returns the SHA-256 hex digest of the UTF-8 text.
 */
export function revisionOf(text: string): SkillRevision {
  return brandString<SkillRevision>(createHash('sha256').update(text, 'utf8').digest('hex'))
}

/**
 * Render a normalized draft as a `SKILL.md` that the filesystem skill provider reads back as the same name,
 * description, guidance, invocation switches, and trimmed body. The frontmatter names `user-invocable: false` and
 * `disable-model-invocation: true` only when a switch is off, and omits `whenToUse` when it is empty. A replacement
 * keeps the previous frontmatter's other keys, such as `metadata`, in their order.
 * @param draft - a normalized draft that passed validation.
 * @param previous - the current file text when the save replaces a skill.
 * @returns the complete file text.
 * @throws Error when `previous` has no frontmatter that parses as a YAML mapping.
 */
export function renderSkillFile(draft: SkillDraft, previous?: string): string {
  const document = previous === undefined ? new Document({}) : previousFrontmatter(previous)
  document.set(NAME, draft.name)
  document.set(DESCRIPTION, draft.description)
  if (draft.whenToUse === '') document.delete(WHEN_TO_USE)
  else document.set(WHEN_TO_USE, draft.whenToUse)
  if (draft.userInvocable) document.delete(USER_INVOCABLE)
  else document.set(USER_INVOCABLE, false)
  if (draft.modelInvocable) document.delete(DISABLE_MODEL_INVOCATION)
  else document.set(DISABLE_MODEL_INVOCATION, true)
  const frontmatter = `---\n${document.toString({ lineWidth: 0 })}---\n`
  return draft.body === '' ? frontmatter : `${frontmatter}\n${draft.body}\n`
}

/** Parse the frontmatter of a current file with the delimiters the filesystem skill provider accepts. */
function previousFrontmatter(text: string): Document {
  const lines = text.split('\n')
  const open = lines[0]?.replace(/\r$/, '')
  const close = lines.findIndex((line, index) => index > 0 && line.replace(/\r$/, '') === '---')
  if (open !== '---' || close < 0) throw /* plain-error: the caller reports it as the cause of a skill-manager/failed RemoteError. */ new Error('the skill file has no YAML frontmatter between "---" lines')
  const document = parseDocument(lines.slice(1, close).join('\n'))
  if (document.errors.length > 0 || !isMap(document.contents)) {
    throw /* plain-error: the caller reports it as the cause of a skill-manager/failed RemoteError. */ new Error('the skill file\'s frontmatter is not a YAML mapping')
  }
  return document
}
