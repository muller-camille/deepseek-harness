/**
 * The shared conversation page: the Session's Markdown transcript, as the "Copy Session as Markdown" action
 * produces it, rendered to HTML, plus a script that polls for new events while the page is open.
 */

import { randomBytes } from 'node:crypto'
import type { SessionEvent } from '@deepseek-ai/dsh-session'
import { formatSessionMarkdown } from '@deepseek-ai/dsh-session-log-export'
import { renderMarkdown } from './page.ts'

/** One rendering of the transcript and the event count it reflects. */
export interface ConversationRender {
  /** Number of committed events rendered; the live poll sends it back to skip unchanged renders. */
  readonly version: number
  /** The transcript title. */
  readonly title: string
  /** Sanitized HTML of the transcript. */
  readonly html: string
}

/** The formatter's own collapsible wrapper lines; the model's copies are escaped before they reach the Markdown. */
const WRAPPER_OPEN = /^<details><summary>(\d+) previous messages?<\/summary>$/gmu
const WRAPPER_CLOSE = /^<\/details>$/gmu

/**
 * Render a committed event snapshot. Raw HTML in the transcript is escaped; the formatter's collapsible
 * "previous messages" wrappers are replaced by placeholders before rendering and restored afterwards, so only
 * those fixed elements become markup.
 * @param events - the Session's committed logical events in order.
 * @returns the rendered transcript.
 */
export async function renderConversation(events: readonly SessionEvent[]): Promise<ConversationRender> {
  const markdown = formatSessionMarkdown(events)
  const title = markdown.slice(2, markdown.indexOf('\n'))
  const marker = `dshshare${randomBytes(12).toString('hex')}`
  const prepared = markdown
    .replace(WRAPPER_OPEN, (_line, count: string) => `${marker}open${count}`)
    .replace(WRAPPER_CLOSE, `${marker}close`)
  const html = (await renderMarkdown(prepared))
    .replace(new RegExp(`<p>${marker}open(\\d+)</p>`, 'gu'), (_paragraph, count: string) =>
      `<details><summary>${count === '1' ? '1 previous message' : `${count} previous messages`}</summary>`)
    .replaceAll(`<p>${marker}close</p>`, '</details>')
  return { version: events.length, title, html }
}

/**
 * Script of the conversation page: polls `live?version=<n>` and, when the transcript changed, replaces the main
 * element, keeps expanded sections open, and follows the end of the page when the viewer was already there. A 404
 * means the link was revoked and stops polling.
 * @param intervalMs - delay between polls.
 * @param revoked - text shown when the link is revoked.
 * @returns the script text.
 */
export function conversationScript(intervalMs: number, revoked: string): string {
  return `(() => {
  const main = document.querySelector('main');
  const detail = document.getElementById('detail');
  let version = Number(main.dataset.version);
  const poll = async () => {
    try {
      const response = await fetch('live?version=' + version, { cache: 'no-store' });
      if (response.status === 404) { detail.textContent = ${JSON.stringify(revoked)}; return; }
      if (response.status === 200) {
        const next = await response.json();
        const following = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 48;
        const open = [...main.querySelectorAll('details')].map(element => element.open);
        main.innerHTML = next.html;
        main.querySelectorAll('details').forEach((element, index) => { element.open = open[index] === true; });
        version = next.version;
        document.title = next.title;
        if (following) window.scrollTo(0, document.documentElement.scrollHeight);
      }
    } catch (error) { console.debug('share-links: poll failed', error); }
    setTimeout(poll, ${String(intervalMs)});
  };
  setTimeout(poll, ${String(intervalMs)});
})();`
}
