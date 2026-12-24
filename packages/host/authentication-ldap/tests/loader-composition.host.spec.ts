import { request as httpRequest } from 'node:http'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { writeFile } from 'node:fs/promises'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { Context, FiberState } from '@deepseek-ai/cordis'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import Include from '@deepseek-ai/cordis-plugin-include'
import * as Connection from '@deepseek-ai/dsh-client-connection'
import * as CredentialsLocal from '@deepseek-ai/dsh-credentials-local'
import WebServer, { type WebEntryUrl } from '@deepseek-ai/dsh-host-webserver'
import * as Ldap from '@deepseek-ai/dsh-host-authentication-ldap'
import { startFakeDirectory } from './fake-ldap.ts'
import { credentialDocument, temporaryDirectory } from './harness.ts'

const SERVICE = { dn: 'cn=dsh,ou=services,dc=corp,dc=test', password: 'service-secret' }
const people = (uid: string) => ({ dn: `uid=${uid},ou=people,dc=corp,dc=test`, uid, password: `${uid}-pass` })

interface Reply { readonly status: number; readonly headers: Record<string, string | string[] | undefined>; readonly body: string }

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

/** The settings that switch sign-in on against the given directory. */
function enabledPolicy(url: string) {
  return { enabled: true, url, bindDn: SERVICE.dn, baseDn: 'ou=people,dc=corp,dc=test', allowedUsers: ['alice', ' BOB '] }
}

/**
 * Boot the plugin's row from a cordis.yml through the Loader.
 * @param rowConfig - the row's `config` lines, given the directory URL; by default the policy switches sign-in on.
 */
async function boot(rowConfig: (url: string) => string[] = url => [
  '  config:',
  '    enabled: true',
  `    url: ${url}`,
  `    bindDn: ${JSON.stringify(SERVICE.dn)}`,
  "    baseDn: 'ou=people,dc=corp,dc=test'",
  '    allowedUsers: [alice, " BOB "]',
  '    failureDelayMs: 0',
  '    timeoutMs: 2000',
]) {
  const root = await temporaryDirectory('dsh-ldap-loader-')
  const directory = await startFakeDirectory({ service: SERVICE, entries: [people('alice'), people('bob'), people('carol')] })
  const credentials = await credentialDocument(root, { LDAP_BIND_PASSWORD: SERVICE.password })
  const configPath = join(root, 'cordis.yml')
  await writeFile(configPath, [
    "- name: '@deepseek-ai/dsh-host-webserver'",
    '  config: { host: 127.0.0.1, port: 0 }',
    "- name: '@deepseek-ai/dsh-client-connection'",
    "- name: '@deepseek-ai/dsh-credentials-local'",
    `  config: { path: ${JSON.stringify(credentials)}, watch: false }`,
    '- id: authentication-ldap',
    "  name: '@deepseek-ai/dsh-host-authentication-ldap'",
    ...rowConfig(directory.url),
    '',
  ].join('\n'))
  const context = new Context()
  onTestFinished(() => context.fiber.dispose())
  context.baseUrl = pathToFileURL(root).href + '/'
  await context.plugin(Loader)
  context.loader.builtins.include = Include
  const modules = new Map<string, unknown>([
    ['@deepseek-ai/dsh-host-webserver', WebServer],
    ['@deepseek-ai/dsh-client-connection', Connection],
    ['@deepseek-ai/dsh-credentials-local', CredentialsLocal],
    ['@deepseek-ai/dsh-host-authentication-ldap', Ldap],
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
  const webServer = context.get('webServer')
  if (webServer === undefined) throw new Error('the Web server did not start')
  const origin = webServer.getOrigin()
  const signIn = (username: string, password: string, headers: Record<string, string> = {}) => exchange(origin, '/login', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', ...headers },
    body: new URLSearchParams({ username, password }).toString(),
  })
  const get = (path: string, headers: Record<string, string> = {}) => exchange(origin, path, { headers })
  const entry = [...context.loader.entries()].find(candidate => candidate.options.id === 'authentication-ldap')
  if (entry === undefined) throw new Error('the LDAP row is missing')
  /** Replace the row's config through the Loader, as a Settings write does. */
  const configure = async (config: Record<string, unknown>) => {
    await context.loader.update(entry.id, { config })
    await context.loader.await()
  }
  const entryUrls = () => {
    const entries: WebEntryUrl[] = []
    context.emit(webServer, 'webserver/entry-url', `${origin}/`, entries)
    return entries
  }
  return { context, directory, origin, signIn, webServer, get, entry, configure, entryUrls }
}

function sessionCookie(reply: Reply): string {
  const value = reply.headers['set-cookie']
  const first = Array.isArray(value) ? value[0] : value
  return String(first).split(';')[0] ?? ''
}

describe('authentication-ldap real Loader composition', () => {
  it('sends a browser without a session to the sign-in page and signs a listed user in', async () => {
    const b = await boot()
    const root = await b.get('/')
    expect(root.status).toBe(303)
    expect(root.headers.location).toBe('login')
    expect((await b.get('/?token=abc')).status).toBe(404)
    expect((await b.get('/index.html')).status).toBe(404)
    const page = await b.get('/login', { 'accept-language': 'de-DE' })
    expect(page.status).toBe(200)
    expect(page.headers['content-security-policy']).toContain("form-action 'self'")
    expect(page.body).toContain('<html lang="en">')
    expect(page.body).toContain('<h1>Sign in to Harness</h1>')
    expect(page.body).toContain('<form method="post" action="login">')
    expect((await exchange(b.origin, '/login', { method: 'HEAD' })).body).toBe('')
    expect((await exchange(b.origin, '/login', { method: 'PUT' })).status).toBe(405)

    const signedIn = await b.signIn('Alice', 'alice-pass')
    expect(signedIn.status).toBe(303)
    expect(signedIn.headers.location).toBe('./')
    const cookie = sessionCookie(signedIn)
    expect(cookie).toMatch(/^dsh-ldap-/u)
    expect(String(signedIn.headers['set-cookie'])).toContain('HttpOnly; SameSite=Strict')
    expect((await b.get('/', { cookie })).status).toBe(404)
    expect((await b.get('/login', { cookie })).headers.location).toBe('./')
    const session = await b.get('/api/ldap.session', { cookie })
    expect(JSON.parse(session.body)).toEqual({ username: 'alice' })
    expect((await b.get('/api/ldap.session')).status).not.toBe(200)
    const connection = b.context.get('connection')
    connection?.authentication.register({
      authenticate: (request) => {
        const token = request.headers instanceof Headers ? null : request.headers['x-token']
        return token === 'yes' ? connection.browserPeer : undefined
      },
    })
    expect(JSON.parse((await b.get('/api/ldap.session', { 'x-token': 'yes' })).body)).toEqual({ username: null })
    expect((await b.get('/', { 'x-token': 'yes' })).status).toBe(404)
    expect(b.directory.binds).toEqual([SERVICE.dn, 'uid=alice,ou=people,dc=corp,dc=test'])
    expect((await b.signIn('bob', 'bob-pass')).status).toBe(303)

    expect(b.entryUrls()).toEqual([{ label: 'dsh web (LDAP sign-in)', url: `${b.origin}/login`, open: true }])
  })

  it('loads a row without settings switched off, and switches it on and off live through the Loader', async () => {
    const b = await boot(() => [])
    const fiber = b.entry.fiber
    const off = async () => {
      expect((await b.get('/')).status).toBe(404)
      expect((await b.get('/login')).headers.location).toBe('./')
      expect((await b.signIn('alice', 'alice-pass')).headers.location).toBe('./')
      expect((await b.get('/api/ldap.session')).status).toBe(401)
      expect(b.entryUrls()).toEqual([])
    }
    await off()

    // The Host refuses this combination; the running references keep their values and the fiber is not remounted.
    const warn = vi.spyOn(b.context.logger, 'warn')
    await b.configure({ enabled: true })
    const refusal = warn.mock.calls.flat().find(argument => argument instanceof Error)
    expect(refusal?.message).toContain('cannot be enabled without url, bindDn, baseDn')
    await off()

    await b.configure(enabledPolicy(b.directory.url))
    expect(b.entry.fiber).toBe(fiber)
    expect((await b.get('/')).headers.location).toBe('login')
    const cookie = sessionCookie(await b.signIn('alice', 'alice-pass'))
    expect(JSON.parse((await b.get('/api/ldap.session', { cookie })).body)).toEqual({ username: 'alice' })

    await b.configure({ ...enabledPolicy(b.directory.url), enabled: false })
    expect(b.entry.fiber).toBe(fiber)
    expect((await b.get('/api/ldap.session', { cookie })).status).toBe(401)
    await off()
  })

  it('refuses to load a row that switches sign-in on without the directory settings', async () => {
    const b = await boot(() => ['  config: { enabled: true }'])
    expect((await b.get('/login')).status).toBe(404)
    expect(b.entry.fiber?.state).toBe(FiberState.FAILED)
  })

  it('refuses wrong passwords, unlisted users, malformed forms, cross-site posts, and an unreachable directory', async () => {
    const b = await boot()
    const wrong = await b.signIn('alice', 'nope')
    expect(wrong.status).toBe(401)
    expect(wrong.body).toContain('The username or password is incorrect')
    expect(wrong.body).toContain('value="alice"')
    expect(wrong.headers['set-cookie']).toBeUndefined()
    const searches = b.directory.searches.length
    const unlisted = await b.signIn('carol', 'carol-pass')
    expect(unlisted.status).toBe(401)
    expect(b.directory.searches).toHaveLength(searches)
    expect((await b.signIn('<b>x</b>', 'p')).body).toContain('value="&#60;b&#62;x&#60;/b&#62;"')
    expect((await b.signIn('alice', '')).status).toBe(400)
    expect((await b.signIn('', 'x')).status).toBe(400)
    expect((await b.signIn('a\u0007b', 'x')).status).toBe(400)
    for (const body of ['password=x', 'username=alice']) {
      expect((await exchange(b.origin, '/login', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body })).status).toBe(400)
    }
    expect((await exchange(b.origin, '/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status).toBe(415)
    expect((await exchange(b.origin, '/login', { method: 'POST', body: 'username=a' })).status).toBe(415)
    expect((await exchange(b.origin, '/login', {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: `username=${'a'.repeat(9000)}&password=x`,
    })).status).toBe(413)
    expect((await b.signIn('alice', 'alice-pass', { origin: 'http://evil.example' })).status).toBe(403)
    await b.directory.close()
    const down = await b.signIn('alice', 'alice-pass')
    expect(down.status).toBe(503)
    expect(down.body).toContain('Sign-in is unavailable')
  })

  it('signs out and shows the signed-out notice', async () => {
    const b = await boot()
    const cookie = sessionCookie(await b.signIn('alice', 'alice-pass'))
    expect((await b.get('/logout', { cookie })).status).toBe(405)
    const out = await exchange(b.origin, '/logout', { method: 'POST', headers: { cookie } })
    expect(out.status).toBe(303)
    expect(out.headers.location).toBe('login?signed-out')
    expect(String(out.headers['set-cookie'])).toContain('Max-Age=0')
    expect((await b.get('/login?signed-out')).body).toContain('You are signed out.')
  })
})
