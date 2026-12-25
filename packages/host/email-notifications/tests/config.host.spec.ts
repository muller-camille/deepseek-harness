import { describe, expect, it } from 'vitest'
import { activeSettings, Config, missingFields, smtpSettings } from '../src/config.ts'

const SERVER = { host: 'smtp.example.test', from: 'harness@example.test', to: ['owner@example.test'] }

describe('email-notifications policy', () => {
  it('defaults to off with no server, sender, or recipient', () => {
    const config = Config({})
    expect(config.enabled.get()).toBe(false)
    expect(config.host.get()).toBeUndefined()
    expect(config.port.get()).toBe(587)
    expect(config.security.get()).toBe('starttls')
    expect(config.username.get()).toBeUndefined()
    expect(config.passwordEnv.get()).toBe('SMTP_PASSWORD')
    expect(config.to.get()).toEqual([])
    expect(config.linkBaseUrl.get()).toBeUndefined()
    expect(config.timeoutMs).toBe(30_000)
    expect(config.maxAnswerChars).toBe(20_000)
    expect(config.maxAttachmentBytes).toBe(7 * 1024 * 1024)
    expect(missingFields(config)).toEqual([])
    expect(smtpSettings(config)).toBeUndefined()
    expect(activeSettings(config)).toBeUndefined()
  })

  it('refuses to switch emails on without a server and a sender, through the validation Cordis runs', () => {
    expect(Config['~standard'].validate({ enabled: true })).toEqual({
      issues: [{ message: 'result emails cannot be enabled without host, from', path: ['enabled'] }],
    })
    expect(Config['~standard'].validate({ enabled: true, host: SERVER.host, to: [] })).toEqual({
      issues: [{ message: 'result emails cannot be enabled without from', path: ['enabled'] }],
    })
    // Each conversation names its own recipients, so the default recipients may be empty.
    const withoutDefaults = Config['~standard'].validate({ enabled: true, host: SERVER.host, from: SERVER.from })
    if (withoutDefaults instanceof Promise || withoutDefaults.issues !== undefined) throw new Error('a policy without default recipients should validate')
    expect(activeSettings(withoutDefaults.value as Config)?.to).toEqual([])
    expect(Config['~standard'].validate({ enabled: 'yes' })).toHaveProperty('issues')
    const accepted = Config['~standard'].validate({ ...SERVER, enabled: true, security: 'none', port: 25, username: 'harness' })
    if (accepted instanceof Promise || accepted.issues !== undefined) throw new Error('a complete policy should validate')
    const config = accepted.value as Config
    const expected = {
      ...SERVER, port: 25, security: 'none', username: 'harness', passwordEnv: 'SMTP_PASSWORD', timeoutMs: 30_000,
    }
    expect(activeSettings(config)).toEqual(expected)
    expect(Object.keys(Config)).not.toContain('~standard')
    // Calling the schema directly checks the fields alone; a server without emails switched on still has settings.
    expect(missingFields(Config({ enabled: true, host: SERVER.host }))).toEqual(['from'])
    const off = Config(SERVER)
    expect(activeSettings(off)).toBeUndefined()
    expect(smtpSettings(off)).toEqual({ ...expected, port: 587, security: 'starttls', username: undefined })
  })

  it('accepts host names and addresses and rejects malformed fields', () => {
    for (const host of ['localhost', 'smtp.example.test', 'smtp.example.test.', '127.0.0.1', '::1', 'fe80::1', '2001:db8::25']) {
      expect(Config({ host }).host.get()).toBe(host)
    }
    expect(Config({ maxAttachmentBytes: 0 }).maxAttachmentBytes).toBe(0)
    for (const linkBaseUrl of ['http://127.0.0.1:8080', 'https://harness.example.test/', 'https://example.test/harness/']) {
      expect(Config({ linkBaseUrl }).linkBaseUrl.get()).toBe(linkBaseUrl)
    }
    const malformed: readonly Record<string, unknown>[] = [
      { host: 'smtp.example.test:587' }, { host: 'smtp://example.test' }, { host: 'a b' }, { host: '' },
      { port: 0 }, { port: 70_000 }, { security: 'ssl' }, { username: '' }, { passwordEnv: 'not a ref' },
      { from: 'Harness <harness@example.test>' }, { from: 'harness' }, { to: ['owner@example.test', 'nobody'] },
      { linkBaseUrl: 'ftp://example.test' }, { linkBaseUrl: 'https://example.test/?q=1' }, { linkBaseUrl: 'https://example.test/#x' },
      { timeoutMs: 10 }, { maxAnswerChars: 0 }, { maxAttachmentBytes: -1 }, { maxAttachmentBytes: 64 * 1024 * 1024 + 1 },
    ]
    for (const invalid of malformed) {
      expect(Config['~standard'].validate(invalid), JSON.stringify(invalid)).toHaveProperty('issues')
    }
  })
})
