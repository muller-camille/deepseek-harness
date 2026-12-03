import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { apply, Config, inject, name } from '../src/index.ts'

describe('compaction-progress configuration', () => {
  it('defaults the poll interval and the reading budget', () => {
    expect(name).toBe('compaction-progress')
    expect(inject).toEqual(['connection'])
    expect(Config({ servers: [{ provider: 'local', progressUrl: 'http://127.0.0.1:8080/progress' }] })).toEqual({
      servers: [{ provider: 'local', progressUrl: 'http://127.0.0.1:8080/progress' }],
      pollIntervalMs: 5_000,
      requestTimeoutMs: 5_000,
    })
  })

  it.each([
    [{ servers: [{ provider: 'local', progressUrl: 'ftp://127.0.0.1/progress' }] }],
    [{ servers: [{ provider: 'local', progressUrl: 'http://127.0.0.1:8080/progress', apiKeyEnv: 'not a name' }] }],
    [{ servers: [{ provider: ' ', progressUrl: 'http://127.0.0.1:8080/progress' }] }],
    [{ servers: [{ provider: 'local', progressUrl: 'http://127.0.0.1:8080/progress' }], pollIntervalMs: 100 }],
  ])('rejects %j', (input) => {
    expect(() => Config(input as Config)).toThrow()
  })

  it('fails loudly without servers or with a provider listed twice', () => {
    expect(() => { apply(new Context(), { servers: [] }) }).toThrow('compaction-progress: configure at least one server under servers')
    const twice = { provider: 'local', progressUrl: 'http://127.0.0.1:8080/progress' }
    expect(() => { apply(new Context(), { servers: [twice, twice] }) })
      .toThrow('compaction-progress: servers lists provider "local" more than once')
  })
})
