import { describe, expect, it } from 'vitest'
import { activeDirectory, Config, missingDirectoryFields } from '../src/config.ts'

const DIRECTORY = { url: 'ldap://dir.corp:389', bindDn: 'cn=a', baseDn: 'dc=b' }

describe('authentication-ldap policy', () => {
  it('defaults to off with no directory settings', () => {
    const config = Config({})
    expect(config.enabled.get()).toBe(false)
    expect(config.url.get()).toBeUndefined()
    expect(config.bindPasswordEnv.get()).toBe('LDAP_BIND_PASSWORD')
    expect(config.userFilter.get()).toBe('(uid={username})')
    expect(config.allowedUsers.get()).toEqual([])
    expect(config.cookieMaxAgeDays).toBe(30)
    expect(missingDirectoryFields(config)).toEqual([])
    expect(activeDirectory(config)).toBeUndefined()
    expect(activeDirectory(Config(DIRECTORY))).toBeUndefined()
  })

  it('refuses to switch sign-in on without the directory settings, through the validation Cordis runs', () => {
    expect(Config['~standard'].validate({ enabled: true })).toEqual({
      issues: [{ message: 'LDAP sign-in cannot be enabled without url, bindDn, baseDn', path: ['enabled'] }],
    })
    expect(Config['~standard'].validate({ enabled: true, url: DIRECTORY.url, bindDn: DIRECTORY.bindDn })).toEqual({
      issues: [{ message: 'LDAP sign-in cannot be enabled without baseDn', path: ['enabled'] }],
    })
    expect(Config['~standard'].validate({ enabled: 'yes' })).toHaveProperty('issues')
    const accepted = Config['~standard'].validate({ ...DIRECTORY, enabled: true, startTls: true, timeoutMs: 500 })
    if (accepted instanceof Promise || accepted.issues !== undefined) throw new Error('a complete policy should validate')
    const config = accepted.value as Config
    expect(activeDirectory(config)).toEqual({ ...DIRECTORY, startTls: true, userFilter: '(uid={username})', timeoutMs: 500 })
    // Calling the schema directly checks the fields alone; the form schema the Host serves omits the requirement.
    expect(missingDirectoryFields(Config({ enabled: true, url: DIRECTORY.url }))).toEqual(['bindDn', 'baseDn'])
    expect(Object.keys(Config)).not.toContain('~standard')
  })

  it('rejects malformed fields', () => {
    for (const invalid of [{ url: 'http://dir.corp' }, { url: 'ldap://dir.corp/path' }, { userFilter: 'uid={username}' }, { userFilter: '(uid=alice)' }, { bindDn: '' }, { bindPasswordEnv: 'not a ref' }]) {
      expect(() => Config({ ...DIRECTORY, ...invalid })).toThrow()
    }
  })
})
