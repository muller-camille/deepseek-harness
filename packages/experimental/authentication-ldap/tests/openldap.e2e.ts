/**
 * Directory checks against a real LDAP server. Set DSH_LDAP_E2E_URL to an ldap:// URL whose directory holds the
 * service account cn=dsh,ou=services,dc=corp,dc=test (password service-secret) and uid=alice,ou=people,dc=corp,dc=test
 * (password alice-pass); the Dev Note in the README describes a matching OpenLDAP setup.
 */
import { describe, expect, it } from 'vitest'
import { verifyCredentials, type DirectorySettings } from '../src/directory.ts'

const url = process.env['DSH_LDAP_E2E_URL']

describe.skipIf(url === undefined)('OpenLDAP', () => {
  const settings: DirectorySettings = {
    url: String(url), startTls: false, bindDn: 'cn=dsh,ou=services,dc=corp,dc=test', bindPassword: 'service-secret',
    baseDn: 'ou=people,dc=corp,dc=test', userFilter: '(&(objectClass=inetOrgPerson)(uid={username}))', timeoutMs: 5000,
  }

  it('accepts the right password and rejects a wrong one, an unknown user, and an injected filter', async () => {
    expect(await verifyCredentials(settings, 'alice', 'alice-pass')).toEqual({ kind: 'accepted', dn: 'uid=alice,ou=people,dc=corp,dc=test' })
    expect(await verifyCredentials(settings, 'alice', 'wrong')).toEqual({ kind: 'rejected' })
    expect(await verifyCredentials(settings, 'nobody', 'x')).toEqual({ kind: 'rejected' })
    expect(await verifyCredentials(settings, '*', 'alice-pass')).toEqual({ kind: 'rejected' })
    expect(await verifyCredentials(settings, 'alice)(uid=*', 'alice-pass')).toEqual({ kind: 'rejected' })
  })

  it('reports a refused service account and a refused StartTLS as unavailable', async () => {
    expect(await verifyCredentials({ ...settings, bindPassword: 'wrong' }, 'alice', 'alice-pass'))
      .toEqual({ kind: 'unavailable', reason: 'the directory refused the service account' })
    expect((await verifyCredentials({ ...settings, startTls: true }, 'alice', 'alice-pass')).kind).toBe('unavailable')
  })
})
