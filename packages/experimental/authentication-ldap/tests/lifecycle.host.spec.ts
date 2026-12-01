import { describe, expect, it, onTestFinished } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import * as Connection from '@deepseek-ai/dsh-client-connection'
import CredentialsLocal from '@deepseek-ai/dsh-credentials-local'
import WebServer from '@deepseek-ai/dsh-host-webserver'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { SettingsNamespace } from '@deepseek-ai/dsh-settings'
import * as Ldap from '../src/index.ts'
import { startFakeDirectory } from './fake-ldap.ts'
import { credentialDocument, temporaryDirectory, writeVolatile } from './harness.ts'

const SERVICE = { dn: 'cn=dsh,dc=corp,dc=test', password: 'service-secret' }
const people = (uid: string) => ({ dn: `uid=${uid},dc=corp,dc=test`, uid, password: `${uid}-pass` })

describe('authentication-ldap lifecycle', () => {
  it('applies allowed-user edits at once, closing removed users\' Peers, and removes its routes on unload', async () => {
    const root = await temporaryDirectory('dsh-ldap-life-')
    const directory = await startFakeDirectory({ service: SERVICE, entries: [people('alice'), people('bob')] })
    const ctx = new Context()
    onTestFinished(() => ctx.fiber.dispose())
    await ctx.plugin(WebServer, { host: '127.0.0.1', port: 0 })
    await ctx.plugin(Connection).await()
    await ctx.plugin(CredentialsLocal, { path: await credentialDocument(root, { LDAP_BIND_PASSWORD: SERVICE.password }), watch: false })
    const config = Ldap.Config({ url: directory.url, bindDn: SERVICE.dn, baseDn: 'dc=corp,dc=test', allowedUsers: ['alice', 'bob'], failureDelayMs: 0 })
    const fiber = ctx.plugin({ name: 'ldap-under-test', inject: Ldap.inject, apply: (scope: Context) => Ldap.apply(scope, config) })
    await fiber.await()
    const origin = ctx.webServer.getOrigin()
    const signIn = async (username: string) => {
      const response = await fetch(`${origin}/login`, {
        method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ username, password: `${username}-pass` }),
      })
      return String(response.headers.get('set-cookie')).split(';')[0] ?? ''
    }
    const alice = await signIn('alice')
    const bob = await signIn('bob')
    const admit = (cookie: string) => ctx.connection.admit({ headers: { host: new URL(origin).host, cookie } })
    const alicePeer = admit(alice)
    const bobPeer = admit(bob)
    if (!('peer' in alicePeer) || !('peer' in bobPeer)) throw new Error('both users should be admitted')
    expect(alicePeer.peer).not.toBe(bobPeer.peer)
    expect(admit(alice)).toEqual(alicePeer)

    writeVolatile(config.allowedUsers, ['bob'])
    ctx.emit('settings/document-updated', brandString<SettingsNamespace>('authentication-ldap'), 2)
    await new Promise(resolve => setImmediate(resolve))
    expect(alicePeer.peer.signal.aborted).toBe(true)
    expect(bobPeer.peer.signal.aborted).toBe(false)
    expect(admit(alice)).toEqual({ rejection: 401 })
    expect(admit(bob)).toEqual(bobPeer)
    const removedLogin = await fetch(`${origin}/login`, { redirect: 'manual', headers: { cookie: alice } })
    expect(removedLogin.status).toBe(200)
    expect((await fetch(`${origin}/`, { redirect: 'manual', headers: { cookie: alice } })).headers.get('location')).toBe('login')
    expect((await fetch(`${origin}/login`, { redirect: 'manual', headers: { cookie: bob } })).headers.get('location')).toBe('./')

    writeVolatile(config.allowedUsers, [])
    expect(admit(bob)).toEqual({ rejection: 401 })
    await new Promise(resolve => setImmediate(resolve))
    expect(bobPeer.peer.signal.aborted).toBe(true)
    writeVolatile(config.allowedUsers, ['bob'])
    const again = admit(bob)
    expect('peer' in again && again.peer !== bobPeer.peer).toBe(true)

    writeVolatile(config.bindPasswordEnv, 'MISSING_REF')
    const refused = await fetch(`${origin}/login`, {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'username=bob&password=bob-pass',
    })
    expect(refused.status).toBe(503)

    await fiber.dispose()
    expect((await fetch(`${origin}/login`)).status).toBe(404)
    if ('peer' in again) expect(again.peer.signal.aborted).toBe(true)
  })

  it('declares its services and validates policy', () => {
    expect(Ldap.name).toBe('authentication-ldap')
    expect(Ldap.inject).toEqual(['connection', 'connection.authentication', 'credentials', 'webServer'])
    const config = Ldap.Config({ url: 'ldap://dir.corp:389', bindDn: 'cn=a', baseDn: 'dc=b' })
    expect(config.userFilter.get()).toBe('(uid={username})')
    expect(config.allowedUsers.get()).toEqual([])
    expect(config.cookieMaxAgeDays).toBe(30)
    for (const invalid of [{ url: 'http://dir.corp' }, { url: 'ldap://dir.corp/path' }, { userFilter: 'uid={username}' }, { userFilter: '(uid=alice)' }]) {
      expect(() => Ldap.Config({ url: 'ldap://dir.corp', bindDn: 'cn=a', baseDn: 'dc=b', ...invalid })).toThrow()
    }
  })
})
