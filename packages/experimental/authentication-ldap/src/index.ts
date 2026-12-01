/**
 * LDAP sign-in for the Web UI. A browser without a session opening the application root is sent to a sign-in page;
 * a submitted username that the configuration lists is checked against the directory by searching with a service
 * account and binding as the found entry, and success sets a signed session cookie. Every listed user signs in as
 * the owner, with the same access the token link grants. The directory settings and the user list are volatile:
 * edits on the Plugins page apply to the next sign-in, and removing a user ends that user's live connections.
 */

import type { IncomingMessage, ServerResponse } from 'node:http'
import { setTimeout as delay } from 'node:timers/promises'
import type { Context, Volatile } from '@deepseek-ai/cordis'
import Schema from '@deepseek-ai/schemastery'
import type {} from '@deepseek-ai/dsh-client-connection'
import type { ConnectionTrustRequest, PeerScope } from '@deepseek-ai/dsh-client-connection'
import { credentialRef, resolveCredentialRef } from '@deepseek-ai/dsh-credentials'
import type {} from '@deepseek-ai/dsh-host-webserver'
import type {} from '@deepseek-ai/dsh-settings'
import { verifyCredentials } from './directory.ts'
import { readForm } from './form.ts'
import { loginPage, loginTextFor, type LoginPageState, type LoginText } from './login-page.ts'
import { LOGIN_PATH, LOGOUT_PATH, SESSION_PATH } from './routes.ts'
import { LdapSessions } from './session.ts'
import type { LdapSessionInfo } from './types.ts'

export type * from './types.ts'

export const name = 'authentication-ldap'
export const inject = ['connection', 'connection.authentication', 'credentials', 'webServer']

/** LDAP sign-in policy; the volatile fields can be edited on the Plugins page. */
export interface Config {
  /** Directory server, `ldap://host[:port]` or `ldaps://host[:port]`. */
  readonly url: Volatile<string>
  /** Upgrade an `ldap://` connection with StartTLS before any password is sent. @default false */
  readonly startTls: Volatile<boolean>
  /** Distinguished name of the read-only service account that searches for users. */
  readonly bindDn: Volatile<string>
  /** Credential reference holding the service account's password. @default 'LDAP_BIND_PASSWORD' */
  readonly bindPasswordEnv: Volatile<string>
  /** Search base for user entries. */
  readonly baseDn: Volatile<string>
  /** Search filter with `{username}` placeholders. @default '(uid={username})' */
  readonly userFilter: Volatile<string>
  /** Usernames that may sign in, compared without regard to case. */
  readonly allowedUsers: Volatile<string[]>
  /** Budget for connecting to the directory and for each operation, in milliseconds. @default 10000 */
  readonly timeoutMs: Volatile<number>
  /** Delay before answering a failed sign-in, in milliseconds. @default 1000 */
  readonly failureDelayMs: number
  /** Absolute session lifetime in days. @default 30 */
  readonly cookieMaxAgeDays: number
}

/** Validate LDAP sign-in policy. */
export const Config = Schema.object({
  url: Schema.string().pattern(/^ldaps?:\/\/[^\s/?#]+\/?$/u).required().volatile(),
  startTls: Schema.boolean().default(false).volatile(),
  bindDn: Schema.string().min(1).required().volatile(),
  bindPasswordEnv: Schema.string().role('credential-ref').pattern(/^[A-Za-z_][A-Za-z0-9_]*$/u).default('LDAP_BIND_PASSWORD').volatile(),
  baseDn: Schema.string().min(1).required().volatile(),
  userFilter: Schema.string().pattern(/^\(.*\{username\}.*\)$/u).default('(uid={username})').volatile(),
  allowedUsers: Schema.array(Schema.string()).default([]).volatile(),
  timeoutMs: Schema.natural().min(1).max(600_000).default(10_000).volatile(),
  failureDelayMs: Schema.natural().max(60_000).default(1000),
  cookieMaxAgeDays: Schema.natural().min(1).max(3650).default(30),
})

/**
 * Normalize a username for comparison and for the session.
 * @param value - a submitted or configured username.
 * @returns the trimmed, lower-case username.
 */
function normalizeUsername(value: string): string {
  return value.trim().toLowerCase()
}

/** Whether a submitted username has a printable form short enough to search for. */
function isUsableUsername(value: string): boolean {
  return value.length > 0 && value.length <= 256 && !/\p{Cc}/u.test(value)
}

/**
 * Register the authentication provider, the sign-in and sign-out routes, the root redirect, and the entry URL.
 * @param ctx - plugin scope.
 * @param config - resolved sign-in policy.
 */
export async function apply(ctx: Context, config: Config): Promise<void> {
  const sessions = await LdapSessions.create(ctx.credentials, config.cookieMaxAgeDays)
  const secure = (): boolean => ctx.webServer.protocol === 'https:'
  const allowed = (): ReadonlySet<string> => new Set(config.allowedUsers.get().map(normalizeUsername))
  /** The allowed user a request's session names; a valid cookie of a removed user names none. */
  const signedInUser = (headers: IncomingMessage['headers'] | Headers): string | undefined => {
    const username = sessions.read(headers, secure())
    return username !== undefined && allowed().has(username) ? username : undefined
  }
  const peers = new Map<string, PeerScope>()
  const peerFor = (username: string): PeerScope => {
    const existing = peers.get(username)
    if (existing !== undefined && !existing.signal.aborted) return existing
    const created = ctx.connection.createPeer({ principal: { kind: 'owner' } })
    peers.set(username, created)
    return created
  }
  const sweep = (): void => {
    const current = allowed()
    for (const [username, peer] of peers) {
      if (current.has(username)) continue
      peers.delete(username)
      ctx.logger.info('authentication-ldap: %s is no longer allowed; closing that user\'s connections', username)
      void peer.dispose()
    }
  }
  ctx.effect(() => async () => {
    const all = [...peers.values()]
    peers.clear()
    await Promise.all(all.map(peer => peer.dispose()))
  }, 'authentication-ldap: user Peers')

  ctx.connection.authentication.register({
    authenticate(request) {
      const username = sessions.read(request.headers, secure())
      if (username === undefined) return undefined
      if (!allowed().has(username)) {
        sweep()
        return undefined
      }
      return peerFor(username)
    },
  })
  ctx.on('settings/document-updated', () => { sweep() })

  ctx.connection.fetch.register({
    path: SESSION_PATH,
    methods: ['GET'],
    requestBody: 'buffered',
    fetch: request => Promise.resolve(new Response(JSON.stringify({
      username: sessions.read(request.headers, secure()) ?? null,
    } satisfies LdapSessionInfo), { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } })),
  })

  const respond = (response: ServerResponse, page: { status: number; headers: Record<string, string>; body: string }): void => {
    response.writeHead(page.status, page.headers)
    response.end(page.body)
  }
  const signIn = async (request: IncomingMessage, response: ServerResponse, text: LoginText): Promise<void> => {
    const form = await readForm(request)
    if (form.kind !== 'fields') {
      respond(response, loginPage({ text, message: { kind: 'error', text: text.incomplete } }, form.kind === 'too-large' ? 413 : 415))
      return
    }
    const submitted = form.fields.get('username') ?? ''
    const password = form.fields.get('password') ?? ''
    const username = normalizeUsername(submitted)
    const retry = (message: string, status: number): LoginPageState & { status: number } => ({
      text, username: submitted.slice(0, 256), message: { kind: 'error', text: message }, status,
    })
    let outcome: (LoginPageState & { status: number }) | undefined
    if (!isUsableUsername(username) || password === '') {
      outcome = retry(text.incomplete, 400)
    } else if (!allowed().has(username)) {
      ctx.logger.warn('authentication-ldap: refused sign-in for %s, which allowedUsers does not list', username)
      outcome = retry(text.rejected, 401)
    } else {
      const bindPassword = await resolveCredentialRef(ctx, credentialRef(config.bindPasswordEnv.get()))
      const verdict = bindPassword === undefined
        ? { kind: 'unavailable' as const, reason: `the credential reference ${config.bindPasswordEnv.get()} holds no value` }
        : await verifyCredentials({
          url: config.url.get(), startTls: config.startTls.get(), bindDn: config.bindDn.get(), bindPassword,
          baseDn: config.baseDn.get(), userFilter: config.userFilter.get(), timeoutMs: config.timeoutMs.get(),
        }, username, password)
      switch (verdict.kind) {
        case 'accepted': {
          const cookie = sessions.issue(request.headers, secure(), username)
          /* v8 ignore next 4 -- the Connection source policy admits only requests whose Host parses, so the session has an audience. */
          if (cookie === undefined) {
            outcome = retry(text.incomplete, 400)
            break
          }
          ctx.logger.info('authentication-ldap: %s signed in as %s', username, verdict.dn)
          response.writeHead(303, { 'cache-control': 'no-store', 'location': './', 'referrer-policy': 'no-referrer', 'set-cookie': cookie })
          response.end()
          return
        }
        case 'rejected':
          ctx.logger.warn('authentication-ldap: the directory refused the sign-in for %s', username)
          outcome = retry(text.rejected, 401)
          break
        case 'unavailable':
          ctx.logger.error('authentication-ldap: sign-in for %s could not be checked: %s', username, verdict.reason)
          outcome = retry(text.unavailable, 503)
          break
      }
    }
    await delay(config.failureDelayMs)
    respond(response, loginPage(outcome, outcome.status))
  }

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact', path: LOGIN_PATH, auth: 'anonymous',
    handler: async (request, response) => {
      const text = loginTextFor(request.headers['accept-language'])
      if (request.method === 'POST') {
        await signIn(request, response, text)
        return
      }
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        response.writeHead(405, { allow: 'GET, HEAD, POST' })
        response.end()
        return
      }
      if (signedInUser(request.headers) !== undefined) {
        response.writeHead(303, { 'cache-control': 'no-store', 'location': './' })
        response.end()
        return
      }
      /* v8 ignore next -- node:http always sets url on server requests. */
      const signedOut = new URL(request.url ?? '/', 'http://dsh.invalid').searchParams.has('signed-out')
      const page = loginPage(signedOut ? { text, message: { kind: 'notice', text: text.signedOut } } : { text }, 200)
      if (request.method === 'HEAD') page.body = ''
      respond(response, page)
    },
  }), 'authentication-ldap: sign-in page')

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact', path: LOGOUT_PATH, auth: 'anonymous',
    handler: (request, response) => {
      request.resume()
      if (request.method !== 'POST') {
        response.writeHead(405, { allow: 'POST' })
        response.end()
        return
      }
      const cookie = sessions.clear(request.headers, secure())
      response.writeHead(303, {
        'cache-control': 'no-store', 'location': 'login?signed-out',
        /* v8 ignore next -- the Connection source policy admits only requests whose Host parses, so the session has an audience. */
        ...cookie === undefined ? {} : { 'set-cookie': cookie },
      })
      response.end()
    },
  }), 'authentication-ldap: sign-out')

  ctx.on('webserver/request', async (request, response, next) => {
    /* v8 ignore next -- node:http always sets url on server requests. */
    const url = new URL(request.url ?? '/', 'http://dsh.invalid')
    if ((request.method !== 'GET' && request.method !== 'HEAD') || url.pathname !== '/' || url.search !== '') {
      await next()
      return
    }
    const facts: ConnectionTrustRequest = { headers: request.headers, method: request.method, url: url.href, socket: request.socket }
    const admission = ctx.connection.admit(facts)
    if (!('rejection' in admission) || admission.rejection !== 401) {
      await next()
      return
    }
    response.writeHead(303, { 'cache-control': 'no-store', 'location': 'login' })
    response.end()
  })

  ctx.on('webserver/entry-url', (baseUrl, entries) => {
    entries.push({ label: 'dsh web (LDAP sign-in)', url: new URL('login', baseUrl).href, open: true })
  })
}
