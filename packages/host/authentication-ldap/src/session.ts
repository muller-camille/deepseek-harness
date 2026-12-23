/**
 * Signed browser session cookies for LDAP sign-in. One cookie per request authority carries the signed-in username
 * and its issue and expiry instants, signed with HMAC-SHA-256 by a secret kept in the credential store, so sessions
 * survive restarts and plugin reloads. The cookie is `HttpOnly`, `SameSite=Strict`, and `Secure` on a TLS listener.
 */

import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { credentialKey, type CredentialProvider, type CredentialRecord } from '@deepseek-ai/dsh-credentials'

const SECRET_KEY = credentialKey('authentication-ldap', 'browser-session')
const SECRET_BYTES = 32
const DAY_MILLISECONDS = 24 * 60 * 60 * 1000
const COOKIE_PREFIX = 'dsh-ldap-'
const PAYLOAD_VERSION = 1

/** Request headers the session reads. */
export type SessionHeaders = Headers | Readonly<Record<string, string | readonly string[] | undefined>>

interface SessionPayload {
  readonly version: typeof PAYLOAD_VERSION
  readonly authority: string
  readonly username: string
  readonly issuedAt: number
  readonly expiresAt: number
}

function header(headers: SessionHeaders, name: string): string | undefined {
  if (headers instanceof Headers) return headers.get(name) ?? undefined
  const value = headers[name]
  return typeof value === 'string' ? value : undefined
}

/**
 * The cookie audience of a request: its Host authority over HTTP, or its origin over TLS.
 * @param headers - request headers.
 * @param secure - whether the receiving listener serves TLS.
 * @returns the audience, or undefined without a parsable Host.
 */
export function requestAudience(headers: SessionHeaders, secure: boolean): string | undefined {
  const host = header(headers, 'host')
  if (host === undefined || !URL.canParse(`${secure ? 'https:' : 'http:'}//${host}`)) return undefined
  const url = new URL(`${secure ? 'https:' : 'http:'}//${host}`)
  return secure ? url.origin : url.host
}

function cookieName(authority: string): string {
  return COOKIE_PREFIX + createHash('sha256').update(authority).digest('base64url')
}

function sessionCookie(authority: string, value: string, maxAgeSeconds: number, secure: boolean): string {
  const attributes = `${cookieName(authority)}=${value}; Max-Age=${String(maxAgeSeconds)}; Path=/; HttpOnly; SameSite=Strict`
  return secure ? `${attributes}; Secure` : attributes
}

function cookieValue(headers: SessionHeaders, name: string): string | undefined {
  for (const segment of header(headers, 'cookie')?.split(';') ?? []) {
    const at = segment.indexOf('=')
    if (at !== -1 && segment.slice(0, at).trim() === name) return segment.slice(at + 1).trim()
  }
  return undefined
}

function sign(secret: Buffer, body: string): Buffer {
  return createHmac('sha256', secret).update(body).digest()
}

function readSecret(record: CredentialRecord | undefined): Buffer | undefined {
  if (record === undefined) return undefined
  const payload: unknown = record.kind === 'grant' ? record.payload : undefined
  const secret: unknown = typeof payload === 'object' && payload !== null ? Reflect.get(payload, 'secret') : undefined
  const bytes = typeof secret === 'string' ? Buffer.from(secret, 'base64url') : undefined
  if (bytes?.byteLength !== SECRET_BYTES) {
    throw /* plain-error: plugin start-up and sign-in report it by its message; nothing reads a code. */ new Error('authentication-ldap: the browser-session credential record has an unsupported format')
  }
  return bytes
}

function isPayload(value: unknown): value is SessionPayload {
  if (typeof value !== 'object' || value === null) return false
  const fields = value as Record<string, unknown>
  return fields.version === PAYLOAD_VERSION && typeof fields.authority === 'string' && typeof fields.username === 'string'
    && Number.isSafeInteger(fields.issuedAt) && Number.isSafeInteger(fields.expiresAt)
}

/** Issues and reads LDAP session cookies with the signing secret. */
export class LdapSessions {
  private constructor(private readonly secret: Buffer, private readonly maxAgeMilliseconds: number) {}

  /**
   * Load the signing secret, creating it when this Harness home has none.
   * @param credentials - the profile's credential provider.
   * @param maxAgeDays - absolute session lifetime in days.
   * @returns the session owner.
   */
  static async create(credentials: Pick<CredentialProvider, 'modifyRecord'>, maxAgeDays: number): Promise<LdapSessions> {
    const record = await credentials.modifyRecord(SECRET_KEY, (current) => {
      if (current !== undefined) {
        readSecret(current)
        return Promise.resolve(undefined)
      }
      return Promise.resolve({ kind: 'grant', payload: { version: 1, secret: randomBytes(SECRET_BYTES).toString('base64url') } })
    })
    const secret = readSecret(record)
    if (secret === undefined) {
      throw /* plain-error: modifyRecord returns the written or current record; none is a provider defect. */ new Error('authentication-ldap: the browser-session credential record was not created')
    }
    return new LdapSessions(secret, maxAgeDays * DAY_MILLISECONDS)
  }

  /**
   * The `Set-Cookie` value that signs one user in for the request's authority.
   * @param headers - the sign-in request's headers.
   * @param secure - whether the receiving listener serves TLS.
   * @param username - the normalized username.
   * @param now - issue instant.
   * @returns the cookie, or undefined when the request names no usable Host.
   */
  issue(headers: SessionHeaders, secure: boolean, username: string, now = Date.now()): string | undefined {
    const authority = requestAudience(headers, secure)
    if (authority === undefined) return undefined
    const payload: SessionPayload = {
      version: PAYLOAD_VERSION, authority, username, issuedAt: now, expiresAt: now + this.maxAgeMilliseconds,
    }
    const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url')
    const value = `v1.${body}.${sign(this.secret, body).toString('base64url')}`
    return sessionCookie(authority, value, Math.floor(this.maxAgeMilliseconds / 1000), secure)
  }

  /**
   * The username a request's valid, unexpired session cookie names.
   * @param headers - request headers carrying Host and Cookie.
   * @param secure - whether the receiving listener serves TLS.
   * @param now - the instant to check expiry against.
   * @returns the username, or undefined without a valid session.
   */
  read(headers: SessionHeaders, secure: boolean, now = Date.now()): string | undefined {
    const authority = requestAudience(headers, secure)
    if (authority === undefined) return undefined
    const [version, body, signature, extra] = cookieValue(headers, cookieName(authority))?.split('.') ?? []
    if (version !== 'v1' || body === undefined || signature === undefined || extra !== undefined) return undefined
    const expected = sign(this.secret, body)
    const actual = Buffer.from(signature, 'base64url')
    if (actual.byteLength !== expected.byteLength || !timingSafeEqual(actual, expected)) return undefined
    let payload: unknown
    try {
      payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'))
    } catch (error: unknown) {
      // A signed body always holds JSON; an unparsable one means a different signer, so the cookie is not ours.
      void error
      return undefined
    }
    if (!isPayload(payload) || payload.authority !== authority) return undefined
    const lifetime = payload.expiresAt - payload.issuedAt
    if (payload.issuedAt > now || payload.expiresAt <= now || lifetime > this.maxAgeMilliseconds) return undefined
    return payload.username
  }
}

/**
 * The `Set-Cookie` value that signs the browser out for the request's authority. Expiring a cookie needs no signing
 * secret, so it works before any session was issued in this process.
 * @param headers - the request's headers.
 * @param secure - whether the receiving listener serves TLS.
 * @returns the expiring cookie, or undefined when the request names no usable Host.
 */
export function expiredSessionCookie(headers: SessionHeaders, secure: boolean): string | undefined {
  const authority = requestAudience(headers, secure)
  return authority === undefined ? undefined : sessionCookie(authority, '', 0, secure)
}
