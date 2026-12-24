import { execFileSync } from 'node:child_process'
import { mkdir, realpath, rm, truncate, writeFile } from 'node:fs/promises'
import { request as httpRequest } from 'node:http'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { describe, expect, it, onTestFinished } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import Include from '@deepseek-ai/cordis-plugin-include'
import { brandString } from '@deepseek-ai/dsh-brand'
import * as Connection from '@deepseek-ai/dsh-client-connection'
import WebServer from '@deepseek-ai/dsh-host-webserver'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import Storage from '@deepseek-ai/dsh-storage'
import * as StorageDomain from '@deepseek-ai/dsh-storage-domain'
import * as StorageJson from '@deepseek-ai/dsh-storage-json'
import * as ShareLinks from '@deepseek-ai/dsh-share-links'
import type { ShareView } from '../src/types.ts'
import { conversation, start, user } from './events.ts'
import { temporaryDirectory } from './harness.ts'

const SID = brandString<SessionId>('session-shared')
const UNTITLED = brandString<SessionId>('session-untitled')
const BROKEN = brandString<SessionId>('session-broken')
const posix = process.platform !== 'win32'

interface Reply { readonly status: number; readonly headers: Record<string, string | string[] | undefined>; readonly body: string }

/** One raw HTTP exchange, so tests control Host, Origin, and unnormalized paths. */
interface ExchangeOptions { method?: string; headers?: Record<string, string>; body?: string }

function exchange(origin: string, path: string, options: ExchangeOptions = {}): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const target = new URL(origin)
    const request = httpRequest({ host: target.hostname, port: target.port, path, method: options.method ?? 'GET', headers: options.headers }, (response) => {
      const chunks: Buffer[] = []
      response.on('data', (chunk: Buffer) => { chunks.push(chunk) })
      response.once('end', () => { resolve({ status: response.statusCode ?? 0, headers: response.headers, body: Buffer.concat(chunks).toString('utf8') }) })
    })
    request.once('error', reject)
    request.end(options.body)
  })
}

async function boot() {
  const root = await realpath(await temporaryDirectory('dsh-share-loader-'))
  const workspace = join(root, 'workspace')
  await mkdir(join(workspace, 'site', 'data'), { recursive: true })
  await mkdir(join(workspace, 'site', 'empty'))
  await mkdir(join(workspace, 'site', 'docs', 'guide'), { recursive: true })
  await writeFile(join(workspace, 'site', 'docs', 'readme.txt'), 'docs')
  await writeFile(join(workspace, 'site', 'index.html'), '<script type="module" src="app.js"></script>')
  await writeFile(join(workspace, 'site', 'app.js'), 'fetch("data/points.json")')
  await writeFile(join(workspace, 'site', 'data', 'points.json'), '[1,2,3]')
  await writeFile(join(workspace, 'site', 'data', 'b.csv'), 'a,b\n1,2\n')
  await writeFile(join(workspace, 'site', 'data', 'c.txt'), 'c')
  await truncate(join(workspace, 'site', 'data', 'c.txt'), 1536 * 1024)
  await writeFile(join(workspace, 'site', 'data', 'd.txt'), 'd'.repeat(2048))
  await writeFile(join(workspace, 'site', '.env'), 'SECRET=1')
  await writeFile(join(workspace, 'report.md'), '# Report\n\n<b>bold</b>')
  await writeFile(join(workspace, 'long.md'), `# Long\n\n${'x'.repeat(200)}`)
  const configPath = join(root, 'cordis.yml')
  await writeFile(configPath, [
    "- name: '@deepseek-ai/dsh-host-webserver'",
    '  config: { host: 127.0.0.1, port: 0 }',
    "- name: '@deepseek-ai/dsh-client-connection'",
    "- name: '@deepseek-ai/dsh-storage'",
    "- name: '@deepseek-ai/dsh-storage-json'",
    `  config: { root: ${JSON.stringify(join(root, 'storage'))} }`,
    "- name: '@deepseek-ai/dsh-storage-domain'",
    '  config: { backend: json }',
    "- name: '@deepseek-ai/dsh-share-links'",
    '  config: { liveRefreshMs: 750, maxListingEntries: 3, maxRenderedMarkdownBytes: 100 }',
    '',
  ].join('\n'))

  let events = conversation('All set: the site builds.')
  const context = new Context()
  onTestFinished(() => context.fiber.dispose())
  context.baseUrl = pathToFileURL(root).href + '/'
  context.provide('sessionQuery', {
    readSession: async (sessionId: SessionId) => {
      if (sessionId === BROKEN) throw new Error('/home/owner/.dsh/sessions/broken.jsonl is unreadable')
      return { events: sessionId === SID ? events : [start(1), user(2, 'hi')] }
    },
  } as never)
  context.provide('workspaceFiles', {
    scopeOf: async (sessionId: SessionId) => [SID, UNTITLED, BROKEN].includes(sessionId)
      ? { sessionId, workspaceRoot: workspace }
      : undefined,
  } as never)
  await context.plugin(Loader)
  context.loader.builtins.include = Include
  const modules = new Map<string, unknown>([
    ['@deepseek-ai/dsh-host-webserver', WebServer],
    ['@deepseek-ai/dsh-client-connection', Connection],
    ['@deepseek-ai/dsh-storage', Storage],
    ['@deepseek-ai/dsh-storage-json', StorageJson],
    ['@deepseek-ai/dsh-storage-domain', StorageDomain],
    ['@deepseek-ai/dsh-share-links', ShareLinks],
  ])
  context.loader.internal = {
    version: 'v2',
    async import(specifier: string) {
      if (!modules.has(specifier)) throw new Error(`unexpected Loader import: ${specifier}`)
      return modules.get(specifier)
    },
  } as never
  await context.loader.create({ name: 'cordis:include', config: { path: pathToFileURL(configPath).href } })
  await context.loader.await()
  const connection = context.get('connection')!
  connection.authentication.register({
    authenticate: (request) => {
      const owner = request.headers instanceof Headers ? request.headers.get('x-owner') : request.headers['x-owner']
      return owner === 'yes' ? connection.browserPeer : undefined
    },
  })
  const origin = context.get('webServer')!.getOrigin()
  const owner = { 'x-owner': 'yes', 'content-type': 'application/json' }
  const create = async (body: unknown) => exchange(origin, '/api/share.create', { method: 'POST', headers: owner, body: JSON.stringify(body) })
  const share = async (body: unknown): Promise<ShareView> => {
    const reply = await create(body)
    expect(reply.status).toBe(200)
    return JSON.parse(reply.body) as ShareView
  }
  return {
    root, workspace, origin, owner, create, share, context,
    setEvents: (next: typeof events) => { events = next },
    get: (path: string, headers: Record<string, string> = {}) => exchange(origin, path, { headers }),
  }
}

describe('share-links real Loader composition', () => {
  it('lets only the owner create, list, and revoke links', async () => {
    const b = await boot()
    expect((await exchange(b.origin, '/api/share.list')).status).not.toBe(200)
    expect((await exchange(b.origin, '/api/share.create', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ target: 'session', sessionId: SID }) })).status).not.toBe(200)

    const conversationLink = await b.share({ target: 'session', sessionId: SID })
    expect(conversationLink).toMatchObject({ target: 'session', sessionId: SID, label: 'Release <plan>', route: `share/${conversationLink.id}/` })
    expect(await b.share({ target: 'session', sessionId: SID })).toEqual(conversationLink)
    expect((await b.share({ target: 'session', sessionId: UNTITLED })).label).toBe('')
    expect((await b.share({ target: 'session', sessionId: BROKEN })).label).toBe('')
    const folder = await b.share({ target: 'path', sessionId: SID, path: 'site' })
    expect(folder).toMatchObject({ target: 'folder', path: join(b.workspace, 'site'), label: 'site' })
    expect(await b.share({ target: 'path', sessionId: SID, path: join(b.workspace, 'site', '..', 'site') })).toEqual(folder)
    expect(await b.share({ target: 'path', sessionId: SID, path: 'report.md' })).toMatchObject({ target: 'file', label: 'report.md' })
    expect((await b.share({ target: 'path', sessionId: SID, path: '/' })).label).toBe('/')

    for (const [body, status] of [
      [{ target: 'session' }, 400],
      ['not json', 400],
      [{ target: 'session', sessionId: 'missing' }, 404],
      [{ target: 'path', sessionId: SID, path: 'missing.txt' }, 404],
      [{ target: 'path', sessionId: SID, path: 'report.md/child' }, 404],
    ] as const) {
      const reply = typeof body === 'string'
        ? await exchange(b.origin, '/api/share.create', { method: 'POST', headers: b.owner, body })
        : await b.create(body)
      expect(reply.status).toBe(status)
    }
    if (posix) {
      execFileSync('mkfifo', [join(b.workspace, 'pipe')])
      expect((await b.create({ target: 'path', sessionId: SID, path: 'pipe' })).status).toBe(400)
    }
    expect((await b.create({ target: 'path', sessionId: SID, path: 'x'.repeat(5000) })).status).toBe(500)

    const listed = JSON.parse((await exchange(b.origin, '/api/share.list', { headers: b.owner })).body) as { shares: ShareView[] }
    expect(listed.shares).toHaveLength(6)
    const revoke = (id: string) => exchange(b.origin, '/api/share.revoke', { method: 'POST', headers: b.owner, body: JSON.stringify({ id }) })
    expect(JSON.parse((await revoke(folder.id)).body)).toEqual({ revoked: true })
    expect(JSON.parse((await revoke(folder.id)).body)).toEqual({ revoked: false })
    expect(JSON.parse((await revoke('../not-an-id')).body)).toEqual({ revoked: false })
    expect((await exchange(b.origin, '/api/share.revoke', { method: 'POST', headers: b.owner, body: '{}' })).status).toBe(400)
    expect((await b.get(`/share/${folder.id}/`)).status).toBe(404)
  })

  it('serves a live, sandboxed conversation page to anyone who reaches the server', async () => {
    const b = await boot()
    const link = await b.share({ target: 'session', sessionId: SID })
    const bare = await b.get(`/share/${link.id}?from=chat`)
    expect(bare.status).toBe(308)
    expect(bare.headers.location).toBe(`${link.id}/?from=chat`)

    const page = await b.get(`/share/${link.id}/`, { 'accept-language': 'fr-FR', 'sec-fetch-site': 'cross-site' })
    expect(page.status).toBe(200)
    expect(page.headers['content-security-policy']).toMatch(/^sandbox allow-scripts/u)
    expect(page.headers['content-security-policy']).not.toContain('allow-same-origin')
    expect(page.body).toContain('<html lang="en">')
    expect(page.body).toContain('Shared conversation · read-only')
    expect(page.body).toContain('<h1>Release &lt;plan&gt;</h1>')
    expect(page.body).toContain(`data-version="${String(8)}"`)
    expect(page.body).toContain('setTimeout(poll, 750)')
    expect(page.body).not.toContain('<b>site</b>')

    expect((await b.get(`/share/${link.id}/live?version=8`, { origin: 'null' })).status).toBe(204)
    b.setEvents([...conversation('All set: the site builds.'), user(8, 'And now?')])
    const live = await b.get(`/share/${link.id}/live?version=8`, { origin: 'null' })
    expect(live.status).toBe(200)
    expect(live.headers['access-control-allow-origin']).toBe('*')
    expect(JSON.parse(live.body)).toMatchObject({ version: 9, title: 'Release <plan>' })
    expect((JSON.parse(live.body) as { html: string }).html).toContain('And now?')
    expect((await b.get(`/share/${link.id}/other`)).status).toBe(404)
    expect((await b.get(`/share/${link.id}/`, { host: 'attacker.example' })).status).toBe(403)

    const broken = await b.share({ target: 'session', sessionId: BROKEN })
    const unreadable = await b.get(`/share/${broken.id}/`)
    expect(unreadable.status).toBe(503)
    expect(unreadable.body).not.toContain('/home/owner')

    for (const path of ['/share', '/share/', '/share/short/', `/share/${'a'.repeat(32)}/`]) {
      const reply = await b.get(path)
      expect(reply.status).toBe(404)
      expect(reply.body).toContain('This link is not shared.')
    }
  })

  it('serves a shared folder as a website, refusing hidden and outside paths', async () => {
    const b = await boot()
    const folder = await b.share({ target: 'path', sessionId: SID, path: 'site' })
    const base = `/share/${folder.id}/`
    const index = await b.get(base)
    expect(index.status).toBe(200)
    expect(index.headers['content-type']).toBe('text/html; charset=utf-8')
    expect(index.headers['content-security-policy']).toMatch(/^sandbox allow-scripts allow-forms/u)
    expect(index.body).toContain('type="module"')
    const script = await b.get(`${base}app.js`, { origin: 'null', 'sec-fetch-site': 'cross-site' })
    expect(script.status).toBe(200)
    expect(script.headers['content-type']).toBe('text/javascript; charset=utf-8')
    expect(script.headers['access-control-allow-origin']).toBe('*')
    expect(script.headers['content-length']).toBe('25')
    expect((await b.get(`${base}data/points.json`, { origin: 'null' })).body).toBe('[1,2,3]')
    const redirect = await b.get(`${base}data?x=1`)
    expect(redirect.status).toBe(308)
    expect(redirect.headers.location).toBe('data/?x=1')

    const listing = await b.get(`${base}data/`, { 'accept-language': 'de' })
    expect(listing.status).toBe(200)
    expect(listing.body).toContain('<a href="../">Parent folder</a>')
    expect(listing.body).toContain('<a href="b.csv">b.csv</a>')
    expect(listing.body).toContain('1.5 MiB')
    expect(listing.body).toContain('2.0 KiB')
    expect(listing.body).toContain('8 B')
    expect(listing.body).toContain('1 more entries are not shown.')
    const empty = await b.get(`${base}empty/`)
    expect(empty.body).toContain('This folder is empty.')
    expect(empty.body).toContain('<a href="../">Parent folder</a>')

    const docs = await b.share({ target: 'path', sessionId: SID, path: 'site/docs' })
    const docsRoot = await b.get(`/share/${docs.id}/`)
    expect(docsRoot.body).toContain('<title>docs</title>')
    expect(docsRoot.body).toContain('<h1>docs</h1>')
    expect(docsRoot.body).toContain('<a href="guide/">guide/</a>')
    expect(docsRoot.body).not.toContain('Parent folder')

    for (const path of [`${base}.env`, `${base}%2e%2e/report.md`, `${base}../report.md`, `${base}data/%2e%2e%2f..%2freport.md`, `${base}missing.txt`, `${base}%E4%BD`]) {
      expect((await b.get(path)).status).toBe(404)
    }
    await rm(join(b.workspace, 'site'), { recursive: true })
    expect((await b.get(base)).status).toBe(404)
  })

  it('serves a shared file, rendering small Markdown as a page', async () => {
    const b = await boot()
    const report = await b.share({ target: 'path', sessionId: SID, path: 'report.md' })
    const page = await b.get(`/share/${report.id}/`)
    expect(page.headers['content-type']).toBe('text/html; charset=utf-8')
    expect(page.body).toContain('<h1>Report</h1>')
    expect(page.body).toContain('&lt;b&gt;bold&lt;/b&gt;')
    expect(page.body).toContain('Shared file · read-only')
    const raw = await b.get(`/share/${report.id}/?raw`)
    expect(raw.headers['content-type']).toBe('text/plain; charset=utf-8')
    expect(raw.body).toBe('# Report\n\n<b>bold</b>')
    expect((await b.get(`/share/${report.id}/other`)).status).toBe(404)
    const long = await b.share({ target: 'path', sessionId: SID, path: 'long.md' })
    expect((await b.get(`/share/${long.id}/`)).headers['content-type']).toBe('text/plain; charset=utf-8')
    await rm(join(b.workspace, 'report.md'))
    expect((await b.get(`/share/${report.id}/`)).status).toBe(404)
  })
})
