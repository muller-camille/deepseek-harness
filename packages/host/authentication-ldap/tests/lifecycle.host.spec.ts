import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { Context, type Fiber } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/cordis-plugin-loader'
import * as Connection from '@deepseek-ai/dsh-client-connection'
import CredentialsLocal from '@deepseek-ai/dsh-credentials-local'
import WebServer, { type WebEntryUrl } from '@deepseek-ai/dsh-host-webserver'
import * as Ldap from '../src/index.ts'
import { startFakeDirectory } from './fake-ldap.ts'
import { credentialDocument, temporaryDirectory, writeVolatile } from './harness.ts'

const SERVICE = { dn: 'cn=dsh,dc=corp,dc=test', password: 'service-secret' }
const people = (uid: string) => ({ dn: `uid=${uid},dc=corp,dc=test`, uid, password: `${uid}-pass` })

/**
 * Start a Web server, Connection, the local credential store, and a directory, then the plugin.
 * @param input - the policy, given the directory URL.
 */
async function start(input: (url: string) => Record<string, unknown>) {
  const root = await temporaryDirectory('dsh-ldap-life-')
  const directory = await startFakeDirectory({ service: SERVICE, entries: [people('alice'), people('bob')] })
  const ctx = new Context()
  onTestFinished(() => ctx.fiber.dispose())
  await ctx.plugin(WebServer, { host: '127.0.0.1', port: 0 })
  await ctx.plugin(Connection).await()
  const document = await credentialDocument(root, { LDAP_BIND_PASSWORD: SERVICE.password })
  await ctx.plugin(CredentialsLocal, { path: document, watch: false }).await()
  const modifyRecord = vi.spyOn(ctx.get('credentials')!, 'modifyRecord')
  const config = Ldap.Config(input(directory.url))
  const fiber = ctx.plugin({ name: 'ldap-under-test', inject: Ldap.inject, apply: (scope: Context) => Ldap.apply(scope, config) })
  const origin = ctx.webServer.getOrigin()
  const host = new URL(origin).host
  const signIn = async (username: string, password = `${username}-pass`) => fetch(`${origin}/login`, {
    method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ username, password }),
  })
  const cookieOf = (response: Response) => String(response.headers.get('set-cookie')).split(';')[0] ?? ''
  const admit = (cookie: string) => ctx.connection.admit({ headers: { host, cookie } })
  const get = (path: string, headers: Record<string, string> = {}) => fetch(`${origin}${path}`, { redirect: 'manual', headers })
  const entryUrls = () => {
    const entries: WebEntryUrl[] = []
    ctx.emit(ctx.webServer, 'webserver/entry-url', `${origin}/`, entries)
    return entries
  }
  return { ctx, config, directory, fiber, origin, modifyRecord, signIn, cookieOf, admit, get, entryUrls }
}

/** Commit a volatile change the way the Loader does: the references first, then the event on the plugin's own scope. */
function commit(fiber: Fiber, change: () => void): Promise<void> {
  change()
  fiber.ctx.emit('loader/volatile-update', [])
  return new Promise(resolve => setImmediate(resolve))
}

describe('authentication-ldap lifecycle', () => {
  it('applies allowed-user edits at once, closing removed users\' Peers, and removes its routes on unload', async () => {
    const b = await start(url => ({ enabled: true, url, bindDn: SERVICE.dn, baseDn: 'dc=corp,dc=test', allowedUsers: ['alice', 'bob'], failureDelayMs: 0 }))
    await b.fiber.await()
    const alice = b.cookieOf(await b.signIn('alice'))
    const bob = b.cookieOf(await b.signIn('bob'))
    const alicePeer = b.admit(alice)
    const bobPeer = b.admit(bob)
    if (!('peer' in alicePeer) || !('peer' in bobPeer)) throw new Error('both users should be admitted')
    expect(alicePeer.peer).not.toBe(bobPeer.peer)
    expect(b.admit(alice)).toEqual(alicePeer)

    await commit(b.fiber, () => { writeVolatile(b.config.allowedUsers, ['bob']) })
    expect(alicePeer.peer.signal.aborted).toBe(true)
    expect(bobPeer.peer.signal.aborted).toBe(false)
    expect(b.admit(alice)).toEqual({ rejection: 401 })
    expect(b.admit(bob)).toEqual(bobPeer)
    expect((await b.get('/login', { cookie: alice })).status).toBe(200)
    expect((await b.get('/', { cookie: alice })).headers.get('location')).toBe('login')
    expect((await b.get('/login', { cookie: bob })).headers.get('location')).toBe('./')

    writeVolatile(b.config.allowedUsers, [])
    expect(b.admit(bob)).toEqual({ rejection: 401 })
    await new Promise(resolve => setImmediate(resolve))
    expect(bobPeer.peer.signal.aborted).toBe(true)
    writeVolatile(b.config.allowedUsers, ['bob'])
    const again = b.admit(bob)
    expect('peer' in again && again.peer !== bobPeer.peer).toBe(true)

    writeVolatile(b.config.bindPasswordEnv, 'MISSING_REF')
    expect((await b.signIn('bob')).status).toBe(503)

    await b.fiber.dispose()
    expect((await b.get('/login')).status).toBe(404)
    if ('peer' in again) expect(again.peer.signal.aborted).toBe(true)
  })

  it('changes nothing about Web access while off, and switching it off ends every LDAP connection', async () => {
    const b = await start(() => ({ allowedUsers: ['alice'], failureDelayMs: 0 }))
    await b.fiber.await()
    const offline = async () => {
      expect((await b.get('/')).status).toBe(404)
      for (const method of ['GET', 'POST', 'PUT']) {
        const login = await fetch(`${b.origin}/login`, { method, redirect: 'manual', ...method === 'GET' ? {} : { body: 'username=alice&password=alice-pass' } })
        expect(login.status).toBe(303)
        expect(login.headers.get('location')).toBe('./')
      }
      expect(b.entryUrls()).toEqual([])
      expect(b.admit('')).toEqual({ rejection: 401 })
    }
    await offline()
    expect(b.directory.binds).toEqual([])
    // A home that never switches sign-in on stores no session secret.
    expect(b.modifyRecord).not.toHaveBeenCalled()

    // The Host refuses this combination before it persists; a reference written anyway still leaves sign-in off.
    await commit(b.fiber, () => { writeVolatile(b.config.enabled, true) })
    await offline()
    expect(b.modifyRecord).not.toHaveBeenCalled()

    await commit(b.fiber, () => {
      writeVolatile(b.config.url, b.directory.url)
      writeVolatile(b.config.bindDn, SERVICE.dn)
      writeVolatile(b.config.baseDn, 'dc=corp,dc=test')
    })
    await vi.waitFor(() => { expect(b.modifyRecord).toHaveBeenCalledOnce() })
    expect((await b.get('/')).headers.get('location')).toBe('login')
    expect(b.entryUrls()).toEqual([{ label: 'dsh web (LDAP sign-in)', url: `${b.origin}/login`, open: true }])
    const cookie = b.cookieOf(await b.signIn('alice'))
    const admitted = b.admit(cookie)
    if (!('peer' in admitted)) throw new Error('alice should be admitted')

    await commit(b.fiber, () => { writeVolatile(b.config.enabled, false) })
    expect(admitted.peer.signal.aborted).toBe(true)
    expect(b.admit(cookie)).toEqual({ rejection: 401 })
    await offline()
    const out = await fetch(`${b.origin}/logout`, { method: 'POST', redirect: 'manual', headers: { cookie } })
    expect(out.status).toBe(303)
    expect(String(out.headers.get('set-cookie'))).toContain('Max-Age=0')

    // Switching on again reuses the loaded secret, so the earlier session is valid once more.
    await commit(b.fiber, () => { writeVolatile(b.config.enabled, true) })
    expect(b.modifyRecord).toHaveBeenCalledOnce()
    expect('peer' in b.admit(cookie)).toBe(true)
  })

  it('answers 503 while the session secret cannot be loaded and loads it on a later sign-in', async () => {
    const b = await start(() => ({ allowedUsers: ['alice'], failureDelayMs: 0 }))
    await b.fiber.await()
    b.modifyRecord.mockRejectedValueOnce(new Error('credential store locked')).mockRejectedValueOnce(new Error('credential store locked'))
    const error = vi.spyOn(b.fiber.ctx.logger, 'error')
    await commit(b.fiber, () => {
      writeVolatile(b.config.url, b.directory.url)
      writeVolatile(b.config.bindDn, SERVICE.dn)
      writeVolatile(b.config.baseDn, 'dc=corp,dc=test')
      writeVolatile(b.config.enabled, true)
    })
    await vi.waitFor(() => { expect(error).toHaveBeenCalledWith(expect.stringContaining('could not be loaded'), expect.stringContaining('locked')) })
    const refused = await b.signIn('alice')
    expect(refused.status).toBe(503)
    expect(await refused.text()).toContain('Sign-in is unavailable')
    expect(b.directory.binds).toEqual([])
    expect((await b.signIn('alice')).status).toBe(303)
    expect(b.modifyRecord).toHaveBeenCalledTimes(3)
  })

  it('fails to start when sign-in is on and the session secret cannot be loaded', async () => {
    const root = await temporaryDirectory('dsh-ldap-life-')
    const ctx = new Context()
    onTestFinished(() => ctx.fiber.dispose())
    await ctx.plugin(WebServer, { host: '127.0.0.1', port: 0 })
    await ctx.plugin(Connection).await()
    await ctx.plugin(CredentialsLocal, { path: await credentialDocument(root, {}), watch: false }).await()
    vi.spyOn(ctx.get('credentials')!, 'modifyRecord').mockRejectedValueOnce(new Error('credential store locked'))
    const config = Ldap.Config({ enabled: true, url: 'ldap://127.0.0.1:1', bindDn: SERVICE.dn, baseDn: 'dc=corp,dc=test' })
    const fiber = ctx.plugin({ name: 'ldap-under-test', inject: Ldap.inject, apply: (scope: Context) => Ldap.apply(scope, config) })
    await expect(fiber.await()).rejects.toThrow('credential store locked')
    expect((await fetch(`${ctx.webServer.getOrigin()}/login`)).status).toBe(404)
  })

  it('declares its services', () => {
    expect(Ldap.name).toBe('authentication-ldap')
    expect(Ldap.inject).toEqual(['connection', 'connection.authentication', 'credentials', 'webServer'])
  })
})
