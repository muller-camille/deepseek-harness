/**
 * HTML documents and response headers of the public share pages. Every response runs in a CSP sandbox without
 * `allow-same-origin`, so a shared page or shared file has an opaque origin: it cannot read the Web application's
 * cookies or storage, and its requests to `/api` carry `Origin: null`, which the request-source policy refuses.
 * Generated pages render Markdown with raw HTML escaped and unsafe link protocols removed, and their CSP admits only
 * the page's own nonce-bearing style and script.
 */

import { randomBytes } from 'node:crypto'
import type { PageText } from './page-text.ts'

/** Sandbox flags of every share response; `allow-same-origin` is never granted. */
const SANDBOX = 'sandbox allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads'

/** Headers every share response carries. */
const COMMON_HEADERS: Readonly<Record<string, string>> = {
  'cache-control': 'no-store',
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
  'x-robots-tag': 'noindex, nofollow',
  // Reads from the opaque-origin shared documents themselves are CORS requests with `Origin: null`.
  'access-control-allow-origin': '*',
}

/**
 * Headers for a shared file's bytes: the sandbox applies when the browser renders the file as a document, such as
 * shared HTML or SVG, and leaves its own subresource loads unrestricted.
 * @param contentType - the file's media type.
 * @returns the response headers.
 */
export function fileHeaders(contentType: string): Headers {
  return new Headers({ ...COMMON_HEADERS, 'content-security-policy': SANDBOX, 'content-type': contentType })
}

/**
 * Headers for a generated page that admits only its own nonce-bearing style and, when given, script.
 * @param nonce - the page's style and script nonce.
 * @param scripted - whether the page carries a script.
 * @returns the response headers.
 */
export function pageHeaders(nonce: string, scripted: boolean): Headers {
  const policy = [
    SANDBOX,
    "default-src 'none'",
    `style-src 'nonce-${nonce}'`,
    ...scripted ? [`script-src 'nonce-${nonce}'`, "connect-src 'self'"] : [],
    'img-src data:',
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join('; ')
  return new Headers({ ...COMMON_HEADERS, 'content-security-policy': policy, 'content-type': 'text/html; charset=utf-8' })
}

/**
 * A fresh nonce for one generated page.
 * @returns base64 text of 16 random bytes.
 */
export function pageNonce(): string {
  return randomBytes(16).toString('base64')
}

/**
 * Escape text for an HTML text node or a double-quoted attribute value.
 * @param text - arbitrary text.
 * @returns the escaped text.
 */
export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/gu, character => `&#${String(character.charCodeAt(0))};`)
}

/**
 * Render Markdown with GitHub Flavored Markdown tables, task lists, strikethrough, footnotes, and autolinks. Raw
 * HTML is escaped, and link or image URLs with unsafe protocols such as `javascript:` are emptied.
 * @param markdown - Markdown source.
 * @returns HTML for the page body.
 */
export async function renderMarkdown(markdown: string): Promise<string> {
  // Imported on the first render, so the plugin loads where micromark's entity decoder needs a DOM, such as the Web preview's worker.
  const [{ micromark }, { gfm, gfmHtml }] = await Promise.all([import('micromark'), import('micromark-extension-gfm')])
  return micromark(markdown, { extensions: [gfm()], htmlExtensions: [gfmHtml()] })
}

const STYLE = `
:root { color-scheme: light dark; --fg: #1f2328; --muted: #59636e; --bg: #ffffff; --panel: #f6f8fa; --line: #d1d9e0; --accent: #0969da; }
@media (prefers-color-scheme: dark) { :root { --fg: #e6edf3; --muted: #9198a1; --bg: #0d1117; --panel: #151b23; --line: #3d444d; --accent: #4493f8; } }
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--fg); font: 15px/1.6 system-ui, -apple-system, "Segoe UI", sans-serif; }
header { position: sticky; top: 0; background: var(--panel); border-bottom: 1px solid var(--line); padding: 8px 16px; color: var(--muted); font-size: 13px; display: flex; gap: 12px; flex-wrap: wrap; justify-content: space-between; }
main { max-width: 860px; margin: 0 auto; padding: 16px 16px 64px; overflow-wrap: anywhere; }
a { color: var(--accent); }
pre { background: var(--panel); border: 1px solid var(--line); border-radius: 6px; padding: 12px; overflow-x: auto; }
code { font: 13px/1.5 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
:not(pre) > code { background: var(--panel); border-radius: 4px; padding: 1px 4px; }
blockquote { margin: 16px 0; padding: 8px 14px; border-left: 4px solid var(--accent); background: var(--panel); border-radius: 0 6px 6px 0; }
details { margin: 12px 0; padding: 4px 12px; border: 1px solid var(--line); border-radius: 6px; }
summary { cursor: pointer; color: var(--muted); }
table { border-collapse: collapse; display: block; overflow-x: auto; }
th, td { border: 1px solid var(--line); padding: 4px 10px; text-align: left; }
img { max-width: 100%; }
.listing td.size { text-align: right; color: var(--muted); white-space: nowrap; }
.notice { color: var(--muted); }
`

/** Content of one generated page. */
export interface PageContent {
  readonly text: PageText
  readonly title: string
  /** Label in the page's header bar. */
  readonly banner: string
  /** Secondary header text, such as the live-update notice. */
  readonly detail?: string
  /** Escaped or sanitized HTML of the main element. */
  readonly body: string
  /** Attributes of the main element, already escaped. */
  readonly mainAttributes?: string
  /** Script text; requires the page headers to admit scripts. */
  readonly script?: string
  readonly nonce: string
}

/**
 * Render one complete generated page.
 * @param page - title, header text, body HTML, optional script, and the nonce its headers admit.
 * @returns the HTML document.
 */
export function htmlPage(page: PageContent): string {
  const detail = page.detail === undefined ? '' : `<span id="detail">${escapeHtml(page.detail)}</span>`
  const script = page.script === undefined ? '' : `<script nonce="${page.nonce}">${page.script}</script>`
  return `<!doctype html>
<html lang="${escapeHtml(page.text.lang)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${escapeHtml(page.title)}</title>
<style nonce="${page.nonce}">${STYLE}</style>
</head>
<body>
<header><span>${escapeHtml(page.banner)}</span>${detail}</header>
<main${page.mainAttributes ?? ''}>${page.body}</main>
${script}
</body>
</html>
`
}

/**
 * A complete page with one notice paragraph, for links that are not shared or cannot be read.
 * @param text - viewer text.
 * @param message - the notice.
 * @param status - HTTP status.
 * @returns the response.
 */
export function noticeResponse(text: PageText, message: string, status: number): Response {
  const nonce = pageNonce()
  return new Response(htmlPage({
    text, title: message, banner: message, body: `<p class="notice">${escapeHtml(message)}</p>`, nonce,
  }), { status, headers: pageHeaders(nonce, false) })
}
