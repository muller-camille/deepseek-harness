import { describe, expect, it } from 'vitest'
import { credentialKey, type CredentialProvider, type CredentialRecord } from '@deepseek-ai/dsh-credentials'
import { expiredSessionCookie, LdapSessions, requestAudience } from '../src/session.ts'

type RecordStore = Pick<CredentialProvider, 'modifyRecord'>

function memoryCredentials(initial?: CredentialRecord): RecordStore {
  let record = initial
  return {
    modifyRecord: async (_key, mutate) => {
      const next = await mutate(record)
      if (next !== undefined) record = next
      return record
    },
  }
}

const HOST = { host: '127.0.0.1:3080' }
const SECRET_KEY = credentialKey('authentication-ldap', 'browser-session')

function cookieOf(setCookie: string | undefined): Record<string, string> {
  const pair = setCookie?.split(';')[0] ?? ''
  return { ...HOST, cookie: `other=1; ${pair}` }
}

describe('LdapSessions', () => {
  it('signs a session for the request authority and reads it back until it expires', async () => {
    const credentials = memoryCredentials()
    const sessions = await LdapSessions.create(credentials, 1)
    const issued = sessions.issue(HOST, false, 'alice', 1_000)
    expect(issued).toMatch(/^dsh-ldap-[A-Za-z0-9_-]{43}=v1\.[^;]+; Max-Age=86400; Path=\/; HttpOnly; SameSite=Strict$/u)
    expect(sessions.read(cookieOf(issued), false, 2_000)).toBe('alice')
    expect(sessions.read(cookieOf(issued), false, 1_000 + 86_400_000)).toBeUndefined()
    expect(sessions.read(cookieOf(issued), false, 500)).toBeUndefined()
    expect(sessions.read({ host: 'other:3080', cookie: cookieOf(issued).cookie }, false, 2_000)).toBeUndefined()
    expect(sessions.read(new Headers(cookieOf(issued)), false, 2_000)).toBe('alice')
    expect(sessions.read(new Headers(HOST), false, 2_000)).toBeUndefined()
    const reloaded = await LdapSessions.create(credentials, 1)
    expect(reloaded.read(cookieOf(issued), false, 2_000)).toBe('alice')
    const shorter = await LdapSessions.create(credentials, 1)
    expect(shorter.read(cookieOf(sessions.issue(HOST, false, 'bob', 2_000)), false, 3_000)).toBe('bob')
    expect(sessions.issue(HOST, true, 'alice', 1_000)).toMatch(/; Secure$/u)
    expect(expiredSessionCookie(HOST, false)).toMatch(/=; Max-Age=0; Path=\/; HttpOnly; SameSite=Strict$/u)
    expect(sessions.issue({}, false, 'alice')).toBeUndefined()
    expect(expiredSessionCookie({}, false)).toBeUndefined()
  })

  it('refuses forged, malformed, and foreign cookies', async () => {
    const sessions = await LdapSessions.create(memoryCredentials(), 30)
    const other = await LdapSessions.create(memoryCredentials(), 30)
    const issued = sessions.issue(HOST, false, 'alice', Date.now()) ?? ''
    const [pair = ''] = issued.split(';')
    const [name, value = ''] = pair.split('=')
    const [, body = '', signature = ''] = value.split('.')
    const forged = (cookieValue: string) => ({ ...HOST, cookie: `${String(name)}=${cookieValue}` })
    expect(other.read(cookieOf(issued), false)).toBeUndefined()
    for (const candidate of [`v2.${body}.${signature}`, `v1.${body}`, `v1.${body}.${signature}.x`, `v1.${body}.AAAA`, 'v1..', '']) {
      expect(sessions.read(forged(candidate), false)).toBeUndefined()
    }
    expect(sessions.read({ host: '127.0.0.1:3080' }, false)).toBeUndefined()
    expect(sessions.read({ cookie: issued }, false)).toBeUndefined()
    expect(sessions.read({ host: 'bad host', cookie: issued }, false)).toBeUndefined()
    expect(sessions.read({ ...HOST, cookie: ['a=1'] }, false)).toBeUndefined()
  })

  it('ignores a validly signed body that is not JSON', async () => {
    const credentials = memoryCredentials()
    const sessions = await LdapSessions.create(credentials, 1)
    const stored = await credentials.modifyRecord(SECRET_KEY, () => Promise.resolve(undefined))
    const payload: unknown = stored?.kind === 'grant' ? stored.payload : undefined
    const secret = Buffer.from(String(typeof payload === 'object' && payload !== null ? Reflect.get(payload, 'secret') : ''), 'base64url')
    const { createHmac } = await import('node:crypto')
    const body = Buffer.from('not json').toString('base64url')
    const signature = createHmac('sha256', secret).update(body).digest('base64url')
    const name = String(sessions.issue(HOST, false, 'x')).split('=')[0]
    expect(sessions.read({ ...HOST, cookie: `${String(name)}=v1.${body}.${signature}` }, false)).toBeUndefined()
    const wrongAudience = Buffer.from(JSON.stringify({ version: 1, authority: 'elsewhere', username: 'x', issuedAt: 1, expiresAt: 2 })).toString('base64url')
    const signed = createHmac('sha256', secret).update(wrongAudience).digest('base64url')
    expect(sessions.read({ ...HOST, cookie: `${String(name)}=v1.${wrongAudience}.${signed}` }, false, 1)).toBeUndefined()
    const notPayload = Buffer.from(JSON.stringify(null)).toString('base64url')
    expect(sessions.read({ ...HOST, cookie: `${String(name)}=v1.${notPayload}.${createHmac('sha256', secret).update(notPayload).digest('base64url')}` }, false)).toBeUndefined()
  })

  it('reads the audience as the Host over HTTP and the origin over TLS', () => {
    expect(requestAudience({ host: 'Example.test:80' }, false)).toBe('example.test')
    expect(requestAudience({ host: 'example.test:443' }, true)).toBe('https://example.test')
    expect(requestAudience({ host: 'a b' }, false)).toBeUndefined()
    expect(requestAudience({}, false)).toBeUndefined()
  })

  it('refuses a stored secret of another format', async () => {
    await expect(LdapSessions.create(memoryCredentials({ kind: 'grant', payload: { secret: 'short' } }), 1)).rejects.toThrow('unsupported format')
    await expect(LdapSessions.create(memoryCredentials({ kind: 'grant', payload: null }), 1)).rejects.toThrow('unsupported format')
    await expect(LdapSessions.create(memoryCredentials({ kind: 'api-key', key: 'x' }), 1)).rejects.toThrow('unsupported format')
    const refusing: RecordStore = { modifyRecord: async () => undefined }
    await expect(LdapSessions.create(refusing, 1)).rejects.toThrow('was not created')
  })
})
