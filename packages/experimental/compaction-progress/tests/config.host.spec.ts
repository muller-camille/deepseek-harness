import { describe, expect, it, vi } from 'vitest'
import { Context, type Volatile } from '@deepseek-ai/cordis'
import { apply, Config, inject, name } from '../src/index.ts'

const LOCAL = { provider: 'local', progressUrl: 'http://127.0.0.1:8080/progress' }
const NO_SERVERS = 'compaction-progress: no servers are configured, so no compaction progress is read; add one under servers'

function validate(value: unknown) {
  return Config['~standard'].validate(value)
}

/**
 * Replace a volatile config value the way the Loader does after a settings write.
 * @param ref - the volatile reference.
 * @param value - the new value.
 */
function writeVolatile<T>(ref: Volatile<T>, value: T): void {
  const write: unknown = Reflect.get(ref, Symbol.for('cosmokit.volatile.write'))
  if (typeof write !== 'function') throw new Error('not a writable volatile reference')
  Reflect.apply(write, ref, [Object.freeze(value)])
}

describe('compaction-progress configuration', () => {
  it('defaults to no servers, the poll interval, and the reading budget', () => {
    expect(name).toBe('compaction-progress')
    expect(inject).toEqual(['connection'])
    for (const input of [undefined, {}]) {
      const config = Config(input)
      expect([config.servers.get(), config.pollIntervalMs.get(), config.requestTimeoutMs.get()]).toEqual([[], 5_000, 5_000])
    }
    expect(Config({ servers: [LOCAL] }).servers.get()).toEqual([LOCAL])
  })

  it.each([
    [{ servers: [{ provider: 'local', progressUrl: 'ftp://127.0.0.1/progress' }] }],
    [{ servers: [{ ...LOCAL, apiKeyEnv: 'not a name' }] }],
    [{ servers: [{ ...LOCAL, provider: ' ' }] }],
    [{ servers: [LOCAL], pollIntervalMs: 100 }],
    [{ servers: [LOCAL], requestTimeoutMs: 60_001 }],
  ])('rejects %j', (input) => {
    expect(validate(input)).toHaveProperty('issues')
  })

  it('refuses a provider listed twice at its second server, which only the Standard Schema validation checks', () => {
    const other = { provider: 'other', progressUrl: 'http://127.0.0.1:8081/progress' }
    expect(validate({ servers: [LOCAL, other, { ...LOCAL, apiKeyEnv: 'LOCAL_KEY' }] })).toEqual({
      issues: [{ message: 'servers lists the provider "local" more than once', path: ['servers', 2, 'provider'] }],
    })
    expect(validate({ servers: [LOCAL, other] })).not.toHaveProperty('issues')
  })

  it('says once at info level that no server is configured, and again after the last one is removed', async () => {
    const ctx = new Context()
    const register = vi.fn(() => () => {})
    ctx.provide('connection', { fetch: { register } } as never)
    const lines: unknown[] = []
    ctx.logger.exporter({ levels: { default: 3 }, export: ({ type, args }) => { if (type === 'info') lines.push(args[0]) } })
    const config = Config({})
    const plugin = ctx.plugin({ name: 'compaction-progress-under-test', inject, apply: (scope: Context) => { apply(scope, config) } })
    await plugin
    const update = (servers: (typeof LOCAL)[]) => {
      writeVolatile(config.servers, servers)
      plugin.ctx.emit('loader/volatile-update', [])
    }
    expect(lines).toEqual([NO_SERVERS])
    writeVolatile(config.pollIntervalMs, 1_000)
    plugin.ctx.emit('loader/volatile-update', [])
    update([LOCAL])
    update([])
    expect(lines).toEqual([NO_SERVERS, NO_SERVERS])
    expect(register).toHaveBeenCalledOnce()
    await ctx.fiber.dispose()
  })
})
