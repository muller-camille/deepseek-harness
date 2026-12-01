import { describe, expect, it } from 'vitest'
import { escapeFilterValue, userFilterFor, verifyCredentials, type DirectorySettings } from '../src/directory.ts'
import { startFakeDirectory } from './fake-ldap.ts'

const SERVICE = { dn: 'cn=dsh,ou=services,dc=corp,dc=test', password: 'service-secret' }
const ALICE = { dn: 'uid=alice,ou=people,dc=corp,dc=test', uid: 'alice', password: 'alice-pass' }

async function directory(entries = [ALICE], answerDelayMs?: number) {
  const fake = await startFakeDirectory({ service: SERVICE, entries, ...answerDelayMs === undefined ? {} : { answerDelayMs } })
  const settings: DirectorySettings = {
    url: fake.url, startTls: false, bindDn: SERVICE.dn, bindPassword: SERVICE.password,
    baseDn: 'ou=people,dc=corp,dc=test', userFilter: '(uid={username})', timeoutMs: 2000,
  }
  return { fake, settings }
}

describe('filters', () => {
  it('escapes filter syntax in usernames', () => {
    expect(escapeFilterValue('a*b(c)\\d\0')).toBe('a\\2ab\\28c\\29\\5cd\\00')
    expect(userFilterFor('(&(objectClass=person)(|(uid={username})(mail={username})))', 'x)(uid=*'))
      .toBe('(&(objectClass=person)(|(uid=x\\29\\28uid=\\2a)(mail=x\\29\\28uid=\\2a)))')
  })
})

describe('verifyCredentials', () => {
  it('searches with the service account, then binds as the one matching entry', async () => {
    const { fake, settings } = await directory()
    expect(await verifyCredentials(settings, 'alice', 'alice-pass')).toEqual({ kind: 'accepted', dn: ALICE.dn })
    expect(fake.binds).toEqual([SERVICE.dn, ALICE.dn])
    expect(fake.searches).toEqual(['(uid=alice)'])
  })

  it('rejects a wrong password, an unknown user, an ambiguous match, and an empty password', async () => {
    const { fake, settings } = await directory([ALICE, { ...ALICE, dn: 'uid=alice,ou=others,dc=corp,dc=test' }, { dn: 'uid=bob,ou=people,dc=corp,dc=test', uid: 'bob', password: 'bob-pass' }])
    expect(await verifyCredentials(settings, 'bob', 'wrong')).toEqual({ kind: 'rejected' })
    expect(await verifyCredentials(settings, 'carol', 'x')).toEqual({ kind: 'rejected' })
    expect(await verifyCredentials(settings, 'alice', 'alice-pass')).toEqual({ kind: 'rejected' })
    expect(await verifyCredentials({ ...settings, userFilter: '(uid=*{username})' }, 'bob', 'bob-pass')).toEqual({ kind: 'rejected' })
    const binds = fake.binds.length
    expect(await verifyCredentials(settings, 'bob', '')).toEqual({ kind: 'rejected' })
    expect(fake.binds).toHaveLength(binds)
  })

  it('rejects a filter matching more entries than the size limit, and reports other directory refusals as unavailable', async () => {
    const twins = [1, 2, 3].map(index => ({ ...ALICE, dn: `uid=alice,ou=t${String(index)},dc=corp,dc=test` }))
    const crowded = await directory(twins)
    expect(await verifyCredentials(crowded.settings, 'alice', 'alice-pass')).toEqual({ kind: 'rejected' })
    const fake = await startFakeDirectory({ service: SERVICE, entries: [{ ...ALICE, locked: true }], baseDn: 'ou=people,dc=corp,dc=test' })
    const settings: DirectorySettings = { ...crowded.settings, url: fake.url }
    expect(String((await verifyCredentials(settings, 'alice', 'alice-pass') as { reason?: string }).reason)).toContain('UnwillingToPerform')
    expect(String((await verifyCredentials({ ...settings, baseDn: 'ou=missing,dc=corp,dc=test' }, 'alice', 'alice-pass') as { reason?: string }).reason)).toContain('NoSuchObject')
  })

  it('reports an unreachable directory, a refused service account, StartTLS refusal, and a timeout as unavailable', async () => {
    const { fake, settings } = await directory()
    expect(await verifyCredentials({ ...settings, bindPassword: 'wrong' }, 'alice', 'alice-pass'))
      .toEqual({ kind: 'unavailable', reason: 'the directory refused the service account' })
    expect((await verifyCredentials({ ...settings, startTls: true }, 'alice', 'alice-pass')).kind).toBe('unavailable')
    await fake.close()
    expect(await verifyCredentials(settings, 'alice', 'alice-pass')).toMatchObject({ kind: 'unavailable' })
    const slow = await directory([ALICE], 500)
    expect(await verifyCredentials({ ...slow.settings, timeoutMs: 100 }, 'alice', 'alice-pass')).toMatchObject({ kind: 'unavailable' })
  })
})
