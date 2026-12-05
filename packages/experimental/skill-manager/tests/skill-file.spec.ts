/** The `SKILL.md` text a save writes and the revision of a file text. */
import { describe, expect, it } from 'vitest'
import { renderSkillFile, revisionOf } from '../src/skill-file.ts'
import type { SkillDraft } from '../src/types.ts'

const DRAFT: SkillDraft = {
  name: 'notes', description: 'Summarize: briefly', whenToUse: 'After a meeting', body: 'Step one.', userInvocable: true, modelInvocable: true,
}

describe('revisionOf', () => {
  it('names a text by its SHA-256 digest', () => {
    expect(revisionOf('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')
    expect(revisionOf('a')).not.toBe(revisionOf('b'))
  })
})

describe('renderSkillFile', () => {
  it('writes the draft fields as frontmatter and the body after a blank line', () => {
    expect(renderSkillFile(DRAFT)).toBe('---\nname: notes\ndescription: "Summarize: briefly"\nwhenToUse: After a meeting\n---\n\nStep one.\n')
  })

  it('keeps the previous frontmatter\'s other keys and accepts CRLF delimiters', () => {
    const previous = '---\r\nname: notes\r\nmetadata:\r\n  owner: docs\r\nwhenToUse: Old\r\n---\r\nOld body.\r\n'
    expect(renderSkillFile({ ...DRAFT, whenToUse: '', modelInvocable: false }, previous))
      .toBe('---\nname: notes\nmetadata:\n  owner: docs\ndescription: "Summarize: briefly"\ndisable-model-invocation: true\n---\n\nStep one.\n')
  })

  it('removes a switch key once the switch is on again', () => {
    const previous = '---\nname: notes\ndescription: Old\nuser-invocable: false\ndisable-model-invocation: true\n---\n'
    expect(renderSkillFile(DRAFT, previous)).toBe(renderSkillFile(DRAFT))
  })

  it('refuses a previous text without frontmatter or whose frontmatter is not a mapping', () => {
    expect(() => renderSkillFile(DRAFT, 'Body only.\n')).toThrow('the skill file has no YAML frontmatter between "---" lines')
    expect(() => renderSkillFile(DRAFT, '---\nname: notes\n')).toThrow('no YAML frontmatter')
    expect(() => renderSkillFile(DRAFT, '---\n- notes\n---\n')).toThrow('the skill file\'s frontmatter is not a YAML mapping')
    expect(() => renderSkillFile(DRAFT, '---\nname: [notes\n---\n')).toThrow('not a YAML mapping')
  })
})
