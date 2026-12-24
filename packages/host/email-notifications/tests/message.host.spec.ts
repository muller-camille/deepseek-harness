import { describe, expect, it } from 'vitest'
import { excerpt, testEmail, turnEmail, UNTITLED, type EmailFormat, type TurnReport } from '../src/message.ts'

const ENDED = Date.UTC(2026, 11, 24, 10, 30)
const FORMAT: EmailFormat = { linkBaseUrl: 'https://harness.example.test/', maxAnswerChars: 1000 }

function report(change: Partial<TurnReport> = {}): TurnReport {
  return { title: 'Release plan', result: { kind: 'answered', cutOff: false, answer: { kind: 'text', text: 'All set.' } }, endedAt: ENDED, ...change }
}

describe('result emails', () => {
  it('reports an answer with the conversation, the end time, and the link', () => {
    expect(turnEmail(report(), FORMAT)).toEqual({
      subject: 'Harness: Release plan — answered',
      text: [
        'All set.', '', '-- ', 'Conversation: Release plan', 'Ended: Thu, 24 Dec 2026 10:30:00 GMT',
        'Open Harness: https://harness.example.test/', '',
      ].join('\n'),
    })
  })

  it('omits the link without an address, and names an untitled conversation', () => {
    for (const title of [undefined, '', ' \n ']) {
      const email = turnEmail(report({ title }), { ...FORMAT, linkBaseUrl: undefined })
      expect(email.subject).toBe(`Harness: ${UNTITLED} — answered`)
      expect(email.text).toContain(`Conversation: ${UNTITLED}\n`)
      expect(email.text).not.toContain('Open Harness')
    }
    expect(turnEmail(report({ title: 'Two\nlines\t here ' }), FORMAT).subject).toBe('Harness: Two lines here — answered')
  })

  it('reports a failure, a cut-off answer, a turn without text, and an unread answer', () => {
    const failed = turnEmail(report({ result: { kind: 'failed', message: 'The model service is unavailable.' } }), FORMAT)
    expect(failed.subject).toBe('Harness: Release plan — failed')
    expect(failed.text.startsWith('The turn failed: The model service is unavailable.\n\n-- \n')).toBe(true)
    const cut = turnEmail(report({ result: { kind: 'answered', cutOff: true, answer: { kind: 'text', text: 'Partial' } } }), FORMAT)
    expect(cut.text.startsWith('Partial\n\n[The answer reached the model\'s output limit and may be cut off.]\n\n-- ')).toBe(true)
    const silent = turnEmail(report({ result: { kind: 'answered', cutOff: false, answer: { kind: 'silent' } } }), FORMAT)
    expect(silent.text.startsWith('The turn ended without a written answer.\n\n-- ')).toBe(true)
    const unread = turnEmail(report({ result: { kind: 'answered', cutOff: false, answer: { kind: 'unread' } } }), FORMAT)
    expect(unread.text.startsWith('Open Harness to read the answer.\n\n-- ')).toBe(true)
  })

  it('cuts answer and error text at the limit, counting code points', () => {
    const long = turnEmail(report({ result: { kind: 'answered', cutOff: true, answer: { kind: 'text', text: 'abcdef' } } }), { ...FORMAT, maxAnswerChars: 4 })
    expect(long.text.startsWith([
      'abcd', '', '[The answer reached the model\'s output limit and may be cut off.]', '',
      '[This email shows the first 4 characters; open Harness for the rest.]', '', '-- ',
    ].join('\n'))).toBe(true)
    const failed = turnEmail(report({ result: { kind: 'failed', message: 'x'.repeat(50) } }), { ...FORMAT, maxAnswerChars: 20 })
    expect(failed.text.startsWith('The turn failed: xxx\n\n[This email shows the first 20 characters')).toBe(true)

    expect(excerpt('abc', 3)).toEqual({ text: 'abc', cut: false })
    expect(excerpt('abcd', 3)).toEqual({ text: 'abc', cut: true })
    expect(excerpt('abc', 1)).toEqual({ text: 'a', cut: true })
    // Surrogate pairs count once and are never split.
    expect(excerpt('😀😀', 2)).toEqual({ text: '😀😀', cut: false })
    expect(excerpt('😀😀😀', 2)).toEqual({ text: '😀😀', cut: true })
    expect(excerpt('a😀b', 2)).toEqual({ text: 'a😀', cut: true })
    expect(excerpt('', 1)).toEqual({ text: '', cut: false })
  })

  it('composes the test email', () => {
    expect(testEmail(ENDED, FORMAT)).toEqual({
      subject: 'Harness: test email',
      text: [
        'This test email from Harness reached you. Harness emails the answer or error when a turn ends in a conversation'
        + ' switched on with Email me the result in its menu.',
        '', '-- ', 'Sent: Thu, 24 Dec 2026 10:30:00 GMT', 'Open Harness: https://harness.example.test/', '',
      ].join('\n'),
    })
    expect(testEmail(ENDED, { ...FORMAT, linkBaseUrl: undefined }).text).not.toContain('Open Harness')
  })
})
