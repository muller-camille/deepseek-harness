/** Draft normalization and validation shared by the Host save and the browser form. */
import { describe, expect, it } from 'vitest'
import { isSkillName } from '@deepseek-ai/dsh-skill'
import { emptySkillDraft, normalizeSkillDraft, skillDraftProblems } from '../src/draft.ts'

describe('skill drafts', () => {
  it('trims every text field and keeps the switches', () => {
    expect(normalizeSkillDraft({
      name: ' notes ', description: '\tSummarize\n', whenToUse: '  ', body: '\n\n  Step one.\n\n', userInvocable: false, modelInvocable: true,
    })).toEqual({ name: 'notes', description: 'Summarize', whenToUse: '', body: 'Step one.', userInvocable: false, modelInvocable: true })
  })

  it('starts a new skill empty with both switches on', () => {
    expect(emptySkillDraft()).toEqual({ name: '', description: '', whenToUse: '', body: '', userInvocable: true, modelInvocable: true })
    expect(emptySkillDraft()).not.toBe(emptySkillDraft())
  })

  it('reports a missing name, a missing description, or neither', () => {
    expect(skillDraftProblems(emptySkillDraft())).toEqual(['name-missing', 'description-missing'])
    expect(skillDraftProblems({ ...emptySkillDraft(), name: 'notes', description: 'Summarize' })).toEqual([])
  })

  it('accepts exactly the names the skill registry accepts', () => {
    const names = ['a', 'a1', '1-2-3', 'release-notes', '-a', 'a-', 'a--b', 'A', 'Release', 'a_b', 'a b', 'ä', 'a.b', '../a']
    for (const name of names) {
      const problems = skillDraftProblems({ ...emptySkillDraft(), name, description: 'Summarize' })
      expect(problems.includes('name-invalid'), name).toBe(!isSkillName(name))
    }
  })
})
