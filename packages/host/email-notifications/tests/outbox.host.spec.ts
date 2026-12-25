/** Background delivery: the password, the recorded outcome, composing to nothing, and closing with sends in flight. */
import { describe, expect, it, vi } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import CredentialsLocal from '@deepseek-ai/dsh-credentials-local'
import type { SmtpSettings } from '../src/config.ts'
import { Outbox } from '../src/outbox.ts'
import { credentialDocument, rootContext, temporaryDirectory } from './harness.ts'
import { startSmtpServer } from './smtp.ts'

const EMAIL = { subject: 'Harness: test email', text: 'Hello.\n', attachments: [] }
const AT = new Date(Date.UTC(2026, 11, 24, 9))

function settings(port: number, change: Partial<SmtpSettings> = {}): SmtpSettings {
  return {
    host: '127.0.0.1', port, security: 'none', username: undefined, passwordEnv: 'SMTP_PASSWORD',
    from: 'harness@example.test', to: ['owner@example.test'], timeoutMs: 5000, ...change,
  }
}

async function bench(refs: Record<string, string> = {}): Promise<{ ctx: Context; outbox: Outbox }> {
  const root = await temporaryDirectory('dsh-email-outbox-')
  const ctx = rootContext()
  await ctx.plugin(CredentialsLocal, { path: await credentialDocument(root, refs), watch: false }).await()
  return { ctx, outbox: new Outbox(ctx, () => AT) }
}

describe('outbox', () => {
  it('signs in with the stored password and records each outcome', async () => {
    const server = await startSmtpServer({ account: { user: 'harness', pass: 'smtp-secret' } })
    const { ctx, outbox } = await bench({ SMTP_PASSWORD: 'smtp-secret' })
    const info = vi.spyOn(ctx.logger, 'info')
    const warn = vi.spyOn(ctx.logger, 'warn')
    expect(outbox.latest()).toBeNull()
    const compose = (): Promise<typeof EMAIL> => Promise.resolve(EMAIL)
    const sent = await outbox.deliver({ kind: 'turn', label: 'the result', settings: settings(server.port, { username: 'harness' }), compose })
    expect(sent).toEqual({ outcome: 'sent', kind: 'turn', at: AT.toISOString() })
    expect(outbox.latest()).toEqual(sent)
    expect(server.messages[0]?.user).toBe('harness')
    expect(info).toHaveBeenCalledWith(expect.stringContaining('emailed'), 'the result', 1)

    const missing = await outbox.deliver({ kind: 'test', label: 'the test', settings: settings(server.port, { username: 'harness', passwordEnv: 'OTHER' }), compose })
    expect(missing).toEqual({
      outcome: 'failed', kind: 'test', at: AT.toISOString(), code: 'EMAIL_PASSWORD_UNAVAILABLE',
      reason: 'the credential reference OTHER holds no value',
    })
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('could not email'), 'the test', 'the credential reference OTHER holds no value')

    vi.spyOn(ctx.get('credentials')!, 'resolve').mockRejectedValueOnce(new Error('credential store locked'))
    const locked = await outbox.deliver({ kind: 'turn', label: 'the result', settings: settings(server.port, { username: 'harness' }), compose })
    expect(locked).toMatchObject({ outcome: 'failed', code: 'EMAIL_PASSWORD_UNAVAILABLE' })
    expect(locked?.outcome === 'failed' && locked.reason).toBe('the credential reference SMTP_PASSWORD could not be read: credential store locked')

    // The server requires a sign-in that settings without a username never attempt.
    const anonymous = await outbox.deliver({ kind: 'turn', label: 'the result', settings: settings(server.port), compose })
    expect(anonymous).toMatchObject({ outcome: 'failed', code: 'EMAIL_SMTP_FAILED' })
    expect(outbox.latest()).toEqual(anonymous)
    expect(outbox.refuse('test', 'EMAIL_SETTINGS_INCOMPLETE', 'nothing saved')).toEqual({
      outcome: 'failed', kind: 'test', at: AT.toISOString(), code: 'EMAIL_SETTINGS_INCOMPLETE', reason: 'nothing saved',
    })
  })

  it('sends nothing for an email that composes to nothing or fails to compose, and records neither', async () => {
    const server = await startSmtpServer()
    const { ctx, outbox } = await bench()
    const error = vi.spyOn(ctx.logger, 'error')
    expect(await outbox.deliver({ kind: 'turn', label: 'the result', settings: settings(server.port), compose: () => Promise.resolve(undefined) })).toBeUndefined()
    expect(await outbox.deliver({ kind: 'turn', label: 'the result', settings: settings(server.port), compose: () => Promise.reject(new Error('defect')) })).toBeUndefined()
    expect(error).toHaveBeenCalledWith(expect.stringContaining('could not prepare'), 'the result', expect.any(Error))
    expect(outbox.latest()).toBeNull()
    expect(server.connections()).toBe(0)
  })

  it('refuses an email without recipients before composing it', async () => {
    const server = await startSmtpServer()
    const { ctx, outbox } = await bench()
    const warn = vi.spyOn(ctx.logger, 'warn')
    const compose = vi.fn((): Promise<typeof EMAIL> => Promise.resolve(EMAIL))
    expect(await outbox.deliver({ kind: 'turn', label: 'the result', settings: settings(server.port, { to: [] }), compose })).toEqual({
      outcome: 'failed', kind: 'turn', at: AT.toISOString(), code: 'EMAIL_NO_RECIPIENTS', reason: 'there is no recipient to send it to',
    })
    expect(compose).not.toHaveBeenCalled()
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('could not email'), 'the result', 'there is no recipient to send it to')
    expect(server.connections()).toBe(0)
  })

  it('hands compose the signal that closing aborts', async () => {
    const { outbox } = await bench()
    const signals: AbortSignal[] = []
    const composing = Promise.withResolvers<undefined>()
    const pending = outbox.deliver({
      kind: 'turn', label: 'the result', settings: settings(1),
      compose: (signal) => { signals.push(signal); return composing.promise },
    })
    expect(signals[0]?.aborted).toBe(false)
    const closing = outbox.close()
    expect(signals[0]?.aborted).toBe(true)
    composing.resolve(undefined)
    await closing
    expect(await pending).toBeUndefined()
  })

  it('aborts the exchanges in flight on close, waits for them, and sends nothing afterwards', async () => {
    const server = await startSmtpServer({ greetingDelay: 10_000 })
    const { ctx, outbox } = await bench()
    const warn = vi.spyOn(ctx.logger, 'warn')
    const pending = outbox.deliver({ kind: 'turn', label: 'the result', settings: settings(server.port), compose: () => Promise.resolve(EMAIL) })
    await expect.poll(() => server.connections()).toBe(1)
    const started = Date.now()
    await outbox.close()
    expect(Date.now() - started).toBeLessThan(5000)
    expect(await pending).toBeUndefined()
    expect(outbox.latest()).toBeNull()
    expect(warn).not.toHaveBeenCalled()

    const composing = Promise.withResolvers<typeof EMAIL>()
    const reopened = new Outbox(ctx, () => AT)
    const late = reopened.deliver({ kind: 'turn', label: 'the result', settings: settings(server.port), compose: () => composing.promise })
    const closing = reopened.close()
    composing.resolve(EMAIL)
    await closing
    expect(await late).toBeUndefined()
    expect(await reopened.deliver({ kind: 'test', label: 'the test', settings: settings(server.port), compose: () => Promise.resolve(EMAIL) })).toBeUndefined()
    expect(server.messages).toEqual([])
  })
})
