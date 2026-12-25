/** The plain-text emails this plugin sends: the result of one turn, and the test sent from Settings. */

/** One email before addressing. */
export interface EmailContent {
  readonly subject: string
  readonly text: string
}

/** How a turn ended, as its email reports it. */
export type TurnOutcome =
  | {
    readonly kind: 'answered'
    /** Whether a step reached the model's output limit, so the answer may be cut off. */
    readonly cutOff: boolean
  }
  | {
    readonly kind: 'failed'
    /** What went wrong, in English. */
    readonly message: string
  }

/** The final answer of an answered turn. */
export type TurnAnswer =
  | { readonly kind: 'text'; readonly text: string }
  /** The turn's assistant messages carried no text, as when the model answered with tool calls alone. */
  | { readonly kind: 'silent' }
  /** The turn's events could not be read, so the email points to Harness instead. */
  | { readonly kind: 'unread' }

/** How a turn ended, with the answer of an answered turn. */
export type TurnResult =
  | (Extract<TurnOutcome, { readonly kind: 'answered' }> & { readonly answer: TurnAnswer })
  | Extract<TurnOutcome, { readonly kind: 'failed' }>

/** What one turn's email reports. */
export interface TurnReport {
  /** The conversation title, or undefined for an untitled conversation. */
  readonly title: string | undefined
  readonly result: TurnResult
  /** Epoch milliseconds the turn ended. */
  readonly endedAt: number
}

/** The formatting choices of one deployment. */
export interface EmailFormat {
  /** The address users open Harness at, or undefined to omit the link. */
  readonly linkBaseUrl: string | undefined
  /** Most characters of answer or error text one email carries. */
  readonly maxAnswerChars: number
}

/** Text that stands for a conversation without a title. */
export const UNTITLED = 'Untitled conversation'

/**
 * The first `limit` Unicode code points of a text.
 * @param text - the whole text.
 * @param limit - most code points kept; at least 1.
 * @returns the kept text and whether anything was cut.
 */
export function excerpt(text: string, limit: number): { readonly text: string; readonly cut: boolean } {
  // A text this short holds at most `limit` code points, so it needs no walk.
  if (text.length <= limit) return { text, cut: false }
  let end = 0
  let count = 0
  for (const point of text) {
    if (count === limit) return { text: text.slice(0, end), cut: true }
    end += point.length
    count += 1
  }
  return { text, cut: false }
}

function oneLine(text: string): string {
  return text.replace(/\s+/gu, ' ').trim()
}

function footer(lines: readonly string[], format: EmailFormat): string {
  const link = format.linkBaseUrl === undefined ? [] : [`Open Harness: ${format.linkBaseUrl}`]
  return ['-- ', ...lines, ...link].join('\n')
}

function body(main: string, format: EmailFormat, notes: readonly string[]): string {
  const kept = excerpt(main, format.maxAnswerChars)
  const cut = kept.cut ? [`This email shows the first ${String(format.maxAnswerChars)} characters; open Harness for the rest.`] : []
  return [kept.text, ...[...notes, ...cut].map(note => `[${note}]`)].join('\n\n')
}

/**
 * Compose the email for one finished turn.
 * @param report - the conversation, how its turn ended, and the answer of an answered turn.
 * @param format - the link and the text limit.
 * @returns the subject `Harness: <title> — answered` or `— failed`, and the plain-text body.
 */
export function turnEmail(report: TurnReport, format: EmailFormat): EmailContent {
  const title = report.title === undefined || oneLine(report.title) === '' ? UNTITLED : oneLine(report.title)
  const meta = [`Conversation: ${title}`, `Ended: ${new Date(report.endedAt).toUTCString()}`]
  const { result } = report
  if (result.kind === 'failed') {
    return {
      subject: `Harness: ${title} — failed`,
      text: `${body(`The turn failed: ${result.message}`, format, [])}\n\n${footer(meta, format)}\n`,
    }
  }
  const notes = result.cutOff ? ['The answer reached the model\'s output limit and may be cut off.'] : []
  let answer: string
  switch (result.answer.kind) {
    case 'text': answer = result.answer.text; break
    case 'silent': answer = 'The turn ended without a written answer.'; break
    case 'unread': answer = 'Open Harness to read the answer.'; break
  }
  return { subject: `Harness: ${title} — answered`, text: `${body(answer, format, notes)}\n\n${footer(meta, format)}\n` }
}

/**
 * Compose the test email sent from Settings.
 * @param sentAt - epoch milliseconds the test was requested.
 * @param format - the link.
 * @returns the subject and the plain-text body.
 */
export function testEmail(sentAt: number, format: EmailFormat): EmailContent {
  return {
    subject: 'Harness: test email',
    text: [
      'This test email from Harness reached you. Harness emails the answer or error when a turn ends in a conversation'
      + ' switched on with Email me the result in its menu.',
      '',
      footer([`Sent: ${new Date(sentAt).toUTCString()}`], format),
      '',
    ].join('\n'),
  }
}
