/**
 * LDAP sign-in for the Web UI, composed into every Web profile and off until `enabled` is true. While it is off, the
 * plugin changes nothing about Web access: its authentication provider admits nobody, the application root is not
 * redirected, the sign-in page redirects to the root, and no entry URL names the sign-in page. While it is on, a
 * browser without a session opening the application root is sent to a sign-in page; a submitted username that the
 * configuration lists is checked against the directory by searching with a service account and binding as the found
 * entry, and success sets a signed session cookie. Every listed user signs in as the owner, with the same access the
 * token link grants. The volatile settings apply at once: switching sign-in off ends every LDAP user's live
 * connections, and removing a user ends that user's.
 */

import type { IncomingMessage, ServerResponse } from 'node:http'
import { setTimeout as delay } from 'node:timers/promises'
import type { Context } from '@deepseek-ai/cordis'
// Type-only: the Loader's `loader/volatile-update` event.
import type {} from '@deepseek-ai/cordis-plugin-loader'
import type {} from '@deepseek-ai/dsh-client-connection'
import type { ConnectionTrustRequest, PeerScope } from '@deepseek-ai/dsh-client-connection'
import { credentialRef, resolveCredentialRef } from '@deepseek-ai/dsh-credentials'
import type {} from '@deepseek-ai/dsh-host-webserver'
import { activeDirectory, type Config } from './config.ts'
import { verifyCredentials, type DirectorySettings, type DirectoryVerdict } from './directory.ts'
import { readForm } from './form.ts'
import { loginPage, loginTextFor, type LoginPageState, type LoginText } from './login-page.ts'
import { LOGIN_PATH, LOGOUT_PATH, SESSION_PATH } from './routes.ts'
import { expiredSessionCookie, LdapSessions, type SessionHeaders } from './session.ts'
import type { LdapSessionInfo } from './types.ts'

export type * from './types.ts'
export { Config } from './config.ts'

export const name = 'authentication-ldap'
export const inject = ['connection', 'connection.authentication', 'credentials', 'webServer']

/** A directory check, carrying the session signer when the directory accepted the user. */
type SignInCheck =
  | { readonly kind: 'accepted'; readonly dn: string; readonly sessions: LdapSessions }
  | Exclude<DirectoryVerdict, { readonly kind: 'accepted' }>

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
 * Register the authentication provider, the sign-in and sign-out routes, the root redirect, and the entry URL; each
 * reads `enabled` per request.
 * @param ctx - plugin scope.
 * @param config - resolved sign-in policy.
 */
export async function apply(ctx: Context, config: Config): Promise<void> {
  const secure = (): boolean => ctx.webServer.protocol === 'https:'
  const enabled = (): boolean => activeDirectory(config) !== undefined
  let sessions: LdapSessions | undefined
  let loading: Promise<LdapSessions> | undefined
  /** Load the signing secret, creating it on first use, so a home that never enables sign-in stores none. */
  const loadSessions = (): Promise<LdapSessions> => loading ??= LdapSessions.create(ctx.credentials, config.cookieMaxAgeDays).then(
    (loaded) => {
      sessions = loaded
      return loaded
    },
    (error: unknown) => {
      // A later sign-in or switch-on retries the load.
      loading = undefined
      throw error
    },
  )
  if (enabled()) await loadSessions()

  const allowed = (): ReadonlySet<string> => new Set(config.allowedUsers.get().map(normalizeUsername))
  /** The username a request's session cookie names while sign-in is on. */
  const sessionUser = (headers: SessionHeaders): string | undefined =>
    enabled() ? sessions?.read(headers, secure()) : undefined
  /** The allowed user a request's session names; a valid cookie of a removed user names none. */
  const signedInUser = (headers: SessionHeaders): string | undefined => {
    const username = sessionUser(headers)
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
  /** Close the connections of every user the current policy no longer admits: all of them while sign-in is off. */
  const sweep = (): void => {
    const current = enabled() ? allowed() : new Set<string>()
    for (const [username, peer] of peers) {
      if (current.has(username)) continue
      peers.delete(username)
      ctx.logger.info('authentication-ldap: closing %s\'s connections; %s', username, enabled() ? 'the user is no longer allowed' : 'LDAP sign-in is off')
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
      const username = sessionUser(request.headers)
      if (username === undefined) return undefined
      if (!allowed().has(username)) {
        sweep()
        return undefined
      }
      return peerFor(username)
    },
  })
  ctx.on('loader/volatile-update', () => {
    sweep()
    if (!enabled()) return
    loadSessions().catch((error: unknown) => {
      ctx.logger.error('authentication-ldap: the browser-session secret could not be loaded: %s', String(error))
    })
  })

  ctx.connection.fetch.register({
    path: SESSION_PATH,
    methods: ['GET'],
    requestBody: 'buffered',
    fetch: request => Promise.resolve(new Response(JSON.stringify({
      username: sessionUser(request.headers) ?? null,
    } satisfies LdapSessionInfo), { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } })),
  })

  const respond = (response: ServerResponse, page: { status: number; headers: Record<string, string>; body: string }): void => {
    response.writeHead(page.status, page.headers)
    response.end(page.body)
  }
  /** Check one listed user against the directory, after making sure a session can be signed for that user. */
  const check = async (directory: Omit<DirectorySettings, 'bindPassword'>, username: string, password: string): Promise<SignInCheck> => {
    const reference = config.bindPasswordEnv.get()
    const bindPassword = await resolveCredentialRef(ctx, credentialRef(reference))
    if (bindPassword === undefined) return { kind: 'unavailable', reason: `the credential reference ${reference} holds no value` }
    let signer: LdapSessions
    try {
      signer = await loadSessions()
    } catch (error: unknown) {
      return { kind: 'unavailable', reason: `the browser-session secret could not be loaded: ${String(error)}` }
    }
    const verdict = await verifyCredentials({ ...directory, bindPassword }, username, password)
    return verdict.kind === 'accepted' ? { ...verdict, sessions: signer } : verdict
  }
  const signIn = async (
    request: IncomingMessage, response: ServerResponse, text: LoginText, directory: Omit<DirectorySettings, 'bindPassword'>,
  ): Promise<void> => {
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
      const verdict = await check(directory, username, password)
      switch (verdict.kind) {
        case 'accepted': {
          const cookie = verdict.sessions.issue(request.headers, secure(), username)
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
      // A sign-in captures the policy once, so a submission started while sign-in is on finishes with those settings.
      const directory = activeDirectory(config)
      if (directory === undefined) {
        // While sign-in is off there is no sign-in page; a bookmark or a stale form leads to the application instead.
        request.resume()
        response.writeHead(303, { 'cache-control': 'no-store', 'location': './' })
        response.end()
        return
      }
      const text = loginTextFor(request.headers['accept-language'])
      if (request.method === 'POST') {
        await signIn(request, response, text, directory)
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

  // Signing out only expires this plugin's cookie, so it answers whether or not sign-in is on.
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact', path: LOGOUT_PATH, auth: 'anonymous',
    handler: (request, response) => {
      request.resume()
      if (request.method !== 'POST') {
        response.writeHead(405, { allow: 'POST' })
        response.end()
        return
      }
      const cookie = expiredSessionCookie(request.headers, secure())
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
    if (!enabled() || (request.method !== 'GET' && request.method !== 'HEAD') || url.pathname !== '/' || url.search !== '') {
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
    if (enabled()) entries.push({ label: 'dsh web (LDAP sign-in)', url: new URL('login', baseUrl).href, open: true })
  })
}
