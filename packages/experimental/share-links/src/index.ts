/**
 * Read-only share links: the owner creates, lists, and revokes links through owner-only `/api` routes, and anyone
 * who can reach the Web server with a link reads the shared conversation, file, or folder at `/share/<id>/`.
 * Pages are live: each request reads the current Session log or the current files, so later messages and file
 * edits appear and a revoked link answers 404 from the next request on. The plugin serves local files and contacts
 * no other host.
 */

import { realpath, stat } from 'node:fs/promises'
import { basename, isAbsolute, resolve } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import Schema from '@deepseek-ai/schemastery'
import { brandString } from '@deepseek-ai/dsh-brand'
import type {} from '@deepseek-ai/dsh-api-workspace-files'
import type {} from '@deepseek-ai/dsh-client-connection'
import type {} from '@deepseek-ai/dsh-host-webserver'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type {} from '@deepseek-ai/dsh-session-query'
import type {} from '@deepseek-ai/dsh-session-title'
import type {} from '@deepseek-ai/dsh-storage-domain'
import { z } from 'zod'
import { conversationScript, renderConversation } from './conversation.ts'
import { isMissingPath } from './errors.ts'
import { decodeSegments, isMarkdown, listDirectory, openFile, resolveFile, resolveInFolder } from './files.ts'
import { pageTextFor, type PageText } from './page-text.ts'
import { escapeHtml, fileHeaders, htmlPage, noticeResponse, pageHeaders, pageNonce, renderMarkdown } from './page.ts'
import { SHARE_CREATE_PATH, SHARE_LIST_PATH, SHARE_PAGE_PREFIX, SHARE_REVOKE_PATH } from './routes.ts'
import { SHARE_LINKS_DOMAIN, ShareRegistry, parseShareId, type PathShareRecord, type SessionShareRecord } from './store.ts'
import type { ShareListResponse, ShareRevokeResponse } from './types.ts'

export type * from './types.ts'

export const name = 'share-links'
export const inject = ['webServer', 'connection', 'storageDomain']

/** Share page policy. */
export interface Config {
  /** Delay between an open conversation page's checks for new messages, in milliseconds. @default 3000 */
  readonly liveRefreshMs?: number
  /** Most entries one folder listing shows. @default 1000 */
  readonly maxListingEntries?: number
  /** Largest Markdown file rendered as a page; a larger one is served as text. @default 4194304 */
  readonly maxRenderedMarkdownBytes?: number
}

/** Validate share page policy. */
export const Config: Schema<Config> = Schema.object({
  liveRefreshMs: Schema.natural().min(500).default(3000),
  maxListingEntries: Schema.natural().min(1).default(1000),
  maxRenderedMarkdownBytes: Schema.natural().min(1).default(4194304),
})

const createSchema = z.discriminatedUnion('target', [
  z.object({ target: z.literal('session'), sessionId: z.string().min(1) }).strict(),
  z.object({ target: z.literal('path'), sessionId: z.string().min(1), path: z.string().min(1) }).strict(),
])

const revokeSchema = z.object({ id: z.string() }).strict()

/**
 * Open the link store and register the owner routes and the public pages.
 * @param ctx - Host context carrying the Web server, the Connection, and domain storage.
 * @param config - resolved share page policy.
 */
export async function apply(ctx: Context, config: Config): Promise<void> {
  const policy = config as Required<Config>
  const domain = await ctx.storageDomain.open(SHARE_LINKS_DOMAIN)
  ctx.effect(() => () => domain.close(), 'share-links: link store')
  const registry = new ShareRegistry(domain.table('links'))

  ctx.connection.fetch.register({
    path: SHARE_LIST_PATH,
    methods: ['GET'],
    requestBody: 'buffered',
    fetch: () => Promise.resolve(json({ shares: registry.list() } satisfies ShareListResponse)),
  })
  ctx.connection.fetch.register({
    path: SHARE_CREATE_PATH,
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: request => createShare(ctx, registry, request),
  })
  ctx.connection.fetch.register({
    path: SHARE_REVOKE_PATH,
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: async (request) => {
      const parsed = revokeSchema.safeParse(await bodyOf(request))
      if (!parsed.success) return json({ error: 'invalid revoke request' }, 400)
      const id = parseShareId(parsed.data.id)
      const revoked = id === undefined ? false : await registry.revoke(id)
      return json({ revoked } satisfies ShareRevokeResponse)
    },
  })
  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: SHARE_PAGE_PREFIX,
    auth: 'public',
    resource: request => sharePage(ctx, registry, policy, request),
  }), 'share-links: public pages')
}

async function bodyOf(request: Request): Promise<unknown> {
  const text = await request.text()
  try {
    const value: unknown = JSON.parse(text)
    return value
  } catch (error: unknown) {
    // JSON.parse of a string throws only SyntaxError: the body is not JSON, which the schema then refuses.
    void error
    return undefined
  }
}

function json(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json; charset=utf-8' } })
}

/**
 * Create or return the link to one conversation, file, or folder. The Session must exist; a relative path resolves
 * against its workspace directory, and the stored path is the resolved real path.
 */
async function createShare(ctx: Context, registry: ShareRegistry, request: Request): Promise<Response> {
  const parsed = createSchema.safeParse(await bodyOf(request))
  if (!parsed.success) return json({ error: 'invalid share request' }, 400)
  const workspaceFiles = ctx.get('workspaceFiles')
  if (workspaceFiles === undefined) return json({ error: 'sharing needs the workspace files service' }, 503)
  const sessionId = brandString<SessionId>(parsed.data.sessionId)
  const scope = await workspaceFiles.scopeOf(sessionId, request.signal)
  if (scope === undefined) return json({ error: 'conversation not found' }, 404)
  if (parsed.data.target === 'session') {
    return json(await registry.ensure({ target: 'session', sessionId, label: await conversationTitle(ctx, sessionId) }))
  }
  const requested = parsed.data.path
  const absolute = isAbsolute(requested) ? requested : resolve(scope.workspaceRoot, requested)
  let path: string
  let directory: boolean
  try {
    path = await realpath(absolute)
    const info = await stat(path)
    if (!info.isFile() && !info.isDirectory()) return json({ error: 'only files and folders can be shared' }, 400)
    directory = info.isDirectory()
  } catch (error: unknown) {
    if (isMissingPath(error)) return json({ error: 'file or folder not found' }, 404)
    ctx.logger.warn('share-links: could not resolve a path to share', error)
    return json({ error: 'the file or folder could not be read' }, 500)
  }
  return json(await registry.ensure({
    target: directory ? 'folder' : 'file', sessionId, path, label: basename(path) || path,
  }))
}

/** The conversation's latest title, or empty when it has none or its log cannot be read. */
async function conversationTitle(ctx: Context, sessionId: SessionId): Promise<string> {
  const sessionQuery = ctx.get('sessionQuery')
  if (sessionQuery === undefined) return ''
  try {
    const { events } = await sessionQuery.readSession(sessionId)
    const latest = events.findLast(event => event.type === 'session/title')
    return latest === undefined ? '' : latest.data.title.trim()
  } catch (error: unknown) {
    ctx.logger.warn('share-links: could not read a conversation title', error)
    return ''
  }
}

/** Answer one public request under `/share`. */
async function sharePage(
  ctx: Context, registry: ShareRegistry, policy: Required<Config>, request: Request,
): Promise<Response> {
  const url = new URL(request.url)
  const text = pageTextFor(request.headers.get('accept-language'))
  const match = /^\/share\/([^/]+)(\/.*)?$/u.exec(url.pathname)
  if (match === null) return notFound(text)
  const id = parseShareId(match[1])
  const record = id === undefined ? undefined : registry.get(id)
  if (id === undefined || record === undefined) return notFound(text)
  const tail = match[2]
  if (tail === undefined) return redirect(`${id}/${url.search}`)
  const rest = tail.slice(1)
  switch (record.target) {
    case 'session': return conversationPage(ctx, record, rest, url, text, policy)
    case 'file': return rest === '' ? fileResponse(await resolveFile(record.path), url, text, policy) : notFound(text)
    case 'folder': return folderPage(record, rest, url, text, policy)
  }
}

function redirect(location: string): Response {
  return new Response(null, { status: 308, headers: { location, 'cache-control': 'no-store' } })
}

function notFound(text: PageText): Response {
  return noticeResponse(text, text.notShared, 404)
}

/** The conversation page at the link root, and its live update at `live?version=<n>`. */
async function conversationPage(
  ctx: Context, record: SessionShareRecord, rest: string, url: URL, text: PageText,
  policy: Required<Config>,
): Promise<Response> {
  if (rest !== '' && rest !== 'live') return notFound(text)
  const sessionQuery = ctx.get('sessionQuery')
  if (sessionQuery === undefined) return noticeResponse(text, text.unavailable, 503)
  let events
  try {
    events = (await sessionQuery.readSession(record.sessionId)).events
  } catch (error: unknown) {
    ctx.logger.warn('share-links: could not read a shared conversation', error)
    return noticeResponse(text, text.unavailable, 503)
  }
  if (rest === 'live') {
    if (url.searchParams.get('version') === String(events.length)) return new Response(null, { status: 204, headers: fileHeaders('text/plain') })
    const render = await renderConversation(events)
    return new Response(JSON.stringify(render), { headers: fileHeaders('application/json; charset=utf-8') })
  }
  const render = await renderConversation(events)
  const nonce = pageNonce()
  return new Response(htmlPage({
    text, nonce, title: render.title, banner: text.sharedConversation, detail: text.liveUpdates,
    body: render.html, mainAttributes: ` data-version="${String(render.version)}"`,
    script: conversationScript(policy.liveRefreshMs, text.revoked),
  }), { headers: pageHeaders(nonce, true) })
}

/** A folder share: files by path, an `index.html` for a folder, else a listing. */
async function folderPage(
  record: PathShareRecord, rest: string, url: URL, text: PageText, policy: Required<Config>,
): Promise<Response> {
  const segments = decodeSegments(rest)
  if (segments === undefined) return notFound(text)
  const entry = await resolveInFolder(record.path, segments)
  if (entry === undefined) return notFound(text)
  if (entry.kind === 'file') return fileResponse(entry, url, text, policy)
  if (rest !== '' && !rest.endsWith('/')) return redirect(`${rest.slice(rest.lastIndexOf('/') + 1)}/${url.search}`)
  const index = await resolveInFolder(record.path, [...segments, 'index.html'])
  if (index?.kind === 'file') return fileResponse(index, url, text, policy)
  const { entries, omitted } = await listDirectory(entry.path, policy.maxListingEntries)
  const rows = entries.map(item => `<tr><td><a href="${escapeHtml(encodeURIComponent(item.name))}${item.directory ? '/' : ''}">${escapeHtml(item.name)}${item.directory ? '/' : ''}</a></td><td class="size">${item.size === undefined ? '' : escapeHtml(formatBytes(item.size))}</td></tr>`)
  const parent = segments.length === 0 ? '' : `<p><a href="../">${escapeHtml(text.parentFolder)}</a></p>`
  const heading = `<h1>${escapeHtml(segments.length === 0 ? record.label : segments.join('/'))}</h1>`
  const table = rows.length === 0
    ? `<p class="notice">${escapeHtml(text.emptyFolder)}</p>`
    : `<table class="listing"><thead><tr><th>${escapeHtml(text.name)}</th><th>${escapeHtml(text.size)}</th></tr></thead><tbody>${rows.join('')}</tbody></table>`
  const more = omitted === 0 ? '' : `<p class="notice">${escapeHtml(text.moreEntries.replace('{count}', String(omitted)))}</p>`
  const nonce = pageNonce()
  return new Response(htmlPage({
    text, nonce, title: segments.at(-1) ?? record.label, banner: text.sharedFolder, body: `${heading}${parent}${table}${more}`,
  }), { headers: pageHeaders(nonce, false) })
}

/** One shared file's bytes, or a Markdown file as a page unless `?raw` is present. */
async function fileResponse(
  entry: { readonly path: string } | undefined, url: URL, text: PageText, policy: Required<Config>,
): Promise<Response> {
  const file = entry === undefined ? undefined : await openFile(entry.path)
  if (entry === undefined || file === undefined) return notFound(text)
  if (isMarkdown(entry.path) && !url.searchParams.has('raw') && file.size <= policy.maxRenderedMarkdownBytes) {
    const markdown = await new Response(file.body).text()
    const nonce = pageNonce()
    return new Response(htmlPage({
      text, nonce, title: basename(entry.path), banner: text.sharedFile, body: await renderMarkdown(markdown),
    }), { headers: pageHeaders(nonce, false) })
  }
  const headers = fileHeaders(file.contentType)
  headers.set('content-length', String(file.size))
  return new Response(file.body, { headers })
}

const BYTE_UNITS = ['B', 'KiB', 'MiB', 'GiB', 'TiB']

function formatBytes(bytes: number): string {
  const exponent = bytes < 1024 ? 0 : Math.min(BYTE_UNITS.length - 1, Math.floor(Math.log2(bytes) / 10))
  return exponent === 0 ? `${String(bytes)} B` : `${(bytes / 1024 ** exponent).toFixed(1)} ${String(BYTE_UNITS[exponent])}`
}
