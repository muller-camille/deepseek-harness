/** Deliveries against a real local SMTP server: plain, STARTTLS, and TLS connections, sign-in, refusals, and aborts. */
import { createServer } from 'node:net'
import { describe, expect, it } from 'vitest'
import type { SmtpSettings } from '../src/config.ts'
import { errorReason, sendEmail } from '../src/mailer.ts'
import { startSmtpServer } from './smtp.ts'

const EMAIL = { subject: 'Harness: Release plan — answered', text: 'All set: the site builds.\n\n-- \nConversation: Release plan\n', attachments: [] }

function settings(port: number, change: Partial<SmtpSettings> = {}): SmtpSettings {
  return {
    host: '127.0.0.1', port, security: 'none', username: undefined, passwordEnv: 'SMTP_PASSWORD',
    from: 'harness@example.test', to: ['owner@example.test'], timeoutMs: 5000, ...change,
  }
}

const ACCOUNT = { user: 'harness', pass: 'smtp-secret' }

const live = (): AbortSignal => new AbortController().signal

describe('SMTP delivery', () => {
  it('sends plain text over an unencrypted connection when security is none, even where the server offers STARTTLS', async () => {
    const server = await startSmtpServer()
    expect(await sendEmail(settings(server.port, { to: ['owner@example.test', 'team@example.test'] }), undefined, EMAIL, live()))
      .toEqual({ kind: 'sent' })
    const [mail] = server.messages
    expect(mail).toMatchObject({ from: 'harness@example.test', to: ['owner@example.test', 'team@example.test'], secure: false, user: undefined })
    expect(mail?.subject).toBe(EMAIL.subject)
    expect(mail?.text).toBe(EMAIL.text)
    expect(mail?.headers.from).toBe('Harness <harness@example.test>')
    expect(mail?.headers['auto-submitted']).toBe('auto-generated')
    expect(mail?.headers['content-type']).toContain('text/plain')
    expect(mail?.attachments).toEqual([])
  })

  it('attaches the bytes it is given, binary or text, under their file names', async () => {
    const server = await startSmtpServer()
    const binary = new Uint8Array(256).map((_byte, index) => index)
    const text = new TextEncoder().encode('name,value\nα,1\n')
    // A view into a larger buffer sends only the bytes it covers.
    const window = new Uint8Array([9, 9, 7, 8, 9, 9]).subarray(2, 4)
    const sent = await sendEmail(settings(server.port), undefined, {
      ...EMAIL, attachments: [{ filename: 'bytes.bin', content: binary }, { filename: 'table.csv', content: text }, { filename: 'tail.dat', content: window }],
    }, live())
    expect(sent).toEqual({ kind: 'sent' })
    const [mail] = server.messages
    expect(mail?.text).toBe(EMAIL.text)
    expect(mail?.attachments.map(file => [file.filename, [...file.content]])).toEqual([
      ['bytes.bin', [...binary]], ['table.csv', [...text]], ['tail.dat', [7, 8]],
    ])
  })

  it('upgrades with STARTTLS before signing in, and refuses a server that cannot upgrade', async () => {
    const server = await startSmtpServer({ account: { user: 'harness', pass: 'smtp-secret' } })
    const secured = settings(server.port, { host: 'localhost', security: 'starttls', username: 'harness' })
    expect(await sendEmail(secured, ACCOUNT, EMAIL, live())).toEqual({ kind: 'sent' })
    expect(server.messages[0]).toMatchObject({ secure: true, user: 'harness' })

    const plain = await startSmtpServer({ starttls: false, account: { user: 'harness', pass: 'smtp-secret' } })
    const refused = await sendEmail(settings(plain.port, { security: 'starttls', username: 'harness' }), ACCOUNT, EMAIL, live())
    expect(refused.kind).toBe('failed')
    expect(plain.messages).toEqual([])
  })

  it('connects with TLS from the first byte', async () => {
    const server = await startSmtpServer({ secure: true })
    expect(await sendEmail(settings(server.port, { host: 'localhost', security: 'tls' }), undefined, EMAIL, live())).toEqual({ kind: 'sent' })
    expect(server.messages[0]?.secure).toBe(true)
  })

  it('reports a refused sign-in, a refused recipient, and an unreachable server with their codes', async () => {
    const server = await startSmtpServer({ account: { user: 'harness', pass: 'smtp-secret' }, refuse: ['gone@example.test'] })
    const wrong = await sendEmail(settings(server.port, { username: 'harness' }), { user: 'harness', pass: 'nope' }, EMAIL, live())
    expect(wrong.kind === 'failed' && wrong.reason).toMatch(/^EAUTH: .*535/u)

    const partial = await sendEmail(settings(server.port, { username: 'harness', to: ['owner@example.test', 'gone@example.test'] }), ACCOUNT, EMAIL, live())
    expect(partial).toEqual({ kind: 'failed', reason: 'the server refused gone@example.test' })
    expect(server.messages.map(mail => mail.to)).toEqual([['owner@example.test']])

    const closed = createServer()
    await new Promise<void>((resolve) => { closed.listen(0, '127.0.0.1', resolve) })
    const address = closed.address()
    if (address === null || typeof address === 'string') throw new Error('no port')
    await new Promise<void>((resolve) => { closed.close(() => { resolve() }) })
    const unreachable = await sendEmail(settings(address.port), undefined, EMAIL, live())
    expect(unreachable.kind === 'failed' && unreachable.reason).toMatch(/^ESOCKET: .*ECONNREFUSED/u)
  })

  it('gives up when the server does not greet within the timeout', async () => {
    const server = await startSmtpServer({ greetingDelay: 5000 })
    const slow = await sendEmail(settings(server.port, { timeoutMs: 200 }), undefined, EMAIL, live())
    expect(slow.kind === 'failed' && slow.reason).toMatch(/^ETIMEDOUT: /u)
  })

  it('stops an exchange in flight when its signal aborts', async () => {
    const server = await startSmtpServer({ greetingDelay: 5000 })
    const abort = new AbortController()
    const pending = sendEmail(settings(server.port), undefined, EMAIL, abort.signal)
    await expect.poll(() => server.connections()).toBe(1)
    abort.abort()
    const outcome = await pending
    expect(outcome.kind).toBe('failed')
    expect(server.messages).toEqual([])
  })

  it('describes failures with and without codes', () => {
    expect(errorReason(Object.assign(new Error('refused'), { code: 'EENVELOPE' }))).toBe('EENVELOPE: refused')
    expect(errorReason(Object.assign(new Error('odd'), { code: 7 }))).toBe('odd')
    expect(errorReason(new Error('plain'))).toBe('plain')
    expect(errorReason('text')).toBe('text')
  })
})
