/**
 * A real local SMTP server for the delivery tests, a trusted self-signed certificate, and a decoder for the messages it
 * receives.
 */
import type { AddressInfo } from 'node:net'
import { getCACertificates, setDefaultCACertificates } from 'node:tls'
import { generate } from 'selfsigned'
import { SMTPServer, type SMTPServerOptions } from 'smtp-server'
import { onTestFinished } from 'vitest'

/** One message the server accepted. */
export interface ReceivedMail {
  readonly from: string
  readonly to: readonly string[]
  /** Whether the message travelled over TLS. */
  readonly secure: boolean
  /** The account the client signed in as, or undefined. */
  readonly user: string | undefined
  readonly subject: string
  readonly headers: Readonly<Record<string, string>>
  readonly text: string
  readonly attachments: readonly ReceivedAttachment[]
}

/** What the fixture server does. */
export interface SmtpServerOptions {
  /** Speak TLS from the first byte. */
  readonly secure?: boolean
  /** Offer STARTTLS on a plain connection. @default true */
  readonly starttls?: boolean
  /** Require this account; without it the server accepts mail without signing in. */
  readonly account?: { readonly user: string; readonly pass: string }
  /** Recipients the server refuses. */
  readonly refuse?: readonly string[]
  /** Wait before the greeting, in milliseconds. */
  readonly greetingDelay?: number
}

/** One running server. */
export interface SmtpFixture {
  readonly port: number
  readonly messages: ReceivedMail[]
  /** TCP connections the server accepted, greeted or not. */
  readonly connections: () => number
}

let pems: { readonly cert: string; readonly key: string } | undefined

/**
 * One self-signed localhost certificate per process, trusted by this process's TLS clients until the test finishes.
 * @returns the certificate and key.
 */
export function trustedCertificate(): { readonly cert: string; readonly key: string } {
  pems ??= (() => {
    const { cert, private: key } = generate([{ name: 'commonName', value: 'localhost' }], {
      keySize: 2048, days: 30, algorithm: 'sha256',
      extensions: [
        { name: 'basicConstraints', cA: false },
        { name: 'keyUsage', digitalSignature: true, keyEncipherment: true },
        { name: 'extKeyUsage', serverAuth: true },
        { name: 'subjectAltName', altNames: [{ type: 2, value: 'localhost' }, { type: 7, ip: '127.0.0.1' }] },
      ],
    })
    return { cert, key }
  })()
  const before = getCACertificates('default')
  setDefaultCACertificates([...before, pems.cert])
  onTestFinished(() => { setDefaultCACertificates(before) })
  return pems
}

function unfold(head: string): Record<string, string> {
  const headers: Record<string, string> = {}
  for (const line of head.replace(/\r\n[ \t]+/gu, ' ').split('\r\n')) {
    const colon = line.indexOf(':')
    if (colon > 0) headers[line.slice(0, colon).toLowerCase()] = line.slice(colon + 1).trim()
  }
  return headers
}

function decodeQuotedPrintable(text: string): string {
  const bytes: number[] = []
  const flat = text.replace(/=\r\n/gu, '')
  for (let index = 0; index < flat.length; index += 1) {
    if (flat[index] === '=' && /^[0-9A-F]{2}$/u.test(flat.slice(index + 1, index + 3))) {
      bytes.push(Number.parseInt(flat.slice(index + 1, index + 3), 16))
      index += 2
    } else {
      bytes.push(...Buffer.from(flat[index] ?? '', 'utf8'))
    }
  }
  return Buffer.from(bytes).toString('utf8')
}

function decodeWords(value: string): string {
  return value
    .replace(/\?=\s+=\?/gu, '?==?')
    .replace(/=\?UTF-8\?([QB])\?([^?]*)\?=/giu, (_word, encoding: string, data: string) => encoding.toUpperCase() === 'B'
      ? Buffer.from(data, 'base64').toString('utf8')
      : decodeQuotedPrintable(data.replace(/_/gu, ' ')))
}

/** One attachment of a received message. */
export interface ReceivedAttachment {
  readonly filename: string
  readonly content: Buffer
}

/** A decoded message: its top-level headers, subject, text part, and attachments. */
export interface DecodedMessage {
  readonly headers: Record<string, string>
  readonly subject: string
  readonly text: string
  readonly attachments: readonly ReceivedAttachment[]
}

function decodePart(head: string, body: string): { readonly headers: Record<string, string>; readonly bytes: Buffer } {
  const headers = unfold(head)
  const encoding = headers['content-transfer-encoding']?.toLowerCase()
  if (encoding === 'quoted-printable') return { headers, bytes: Buffer.from(decodeQuotedPrintable(body), 'utf8') }
  if (encoding === 'base64') return { headers, bytes: Buffer.from(body.replace(/\s+/gu, ''), 'base64') }
  return { headers, bytes: Buffer.from(body, 'utf8') }
}

function filenameOf(headers: Record<string, string>): string | undefined {
  const match = /filename\*?=(?:"([^"]*)"|([^;\s]+))/u.exec(headers['content-disposition'] ?? '')
  return match === null ? undefined : decodeWords(match[1] ?? match[2] ?? '')
}

/**
 * Decode a message as nodemailer writes it: one text part, or a multipart/mixed message with a text part and
 * attachments.
 * @param raw - the message as the server received it.
 * @returns its headers, decoded subject, decoded text, and attachments.
 */
export function decodeMessage(raw: string): DecodedMessage {
  const split = raw.indexOf('\r\n\r\n')
  const top = decodePart(raw.slice(0, split), raw.slice(split + 4))
  const subject = decodeWords(top.headers.subject ?? '')
  const boundary = /boundary="?([^";]+)"?/u.exec(top.headers['content-type'] ?? '')?.[1]
  if (boundary === undefined) return { headers: top.headers, subject, text: top.bytes.toString('utf8').replace(/\r\n/gu, '\n'), attachments: [] }
  let text = ''
  const attachments: ReceivedAttachment[] = []
  for (const chunk of raw.slice(split + 4).split(`--${boundary}`).slice(1)) {
    if (chunk.startsWith('--')) break
    const part = chunk.replace(/^\r\n/u, '').replace(/\r\n$/u, '')
    const at = part.indexOf('\r\n\r\n')
    const decoded = decodePart(part.slice(0, at), part.slice(at + 4))
    const filename = filenameOf(decoded.headers)
    if (filename === undefined) text = decoded.bytes.toString('utf8').replace(/\r\n/gu, '\n')
    else attachments.push({ filename, content: decoded.bytes })
  }
  return { headers: top.headers, subject, text, attachments }
}

/**
 * Start a real SMTP server on a loopback port, stopped when the test finishes.
 * @param options - TLS, sign-in, and refusal behavior.
 * @returns the port and the messages it accepted.
 */
export async function startSmtpServer(options: SmtpServerOptions = {}): Promise<SmtpFixture> {
  const messages: ReceivedMail[] = []
  let connections = 0
  const certificate = options.secure === true || options.starttls !== false ? trustedCertificate() : undefined
  const settings: SMTPServerOptions = {
    logger: false,
    secure: options.secure === true,
    ...certificate === undefined ? {} : { key: certificate.key, cert: certificate.cert },
    ...options.starttls === false ? { hideSTARTTLS: true, disabledCommands: ['STARTTLS'] } : {},
    authOptional: options.account === undefined,
    allowInsecureAuth: true,
    greetingDelay: options.greetingDelay ?? 0,
    onAuth(auth, _session, callback) {
      const account = options.account
      if (account !== undefined && auth.username === account.user && auth.password === account.pass) {
        callback(null, { user: auth.username })
        return
      }
      callback(Object.assign(new Error('Invalid username or password'), { responseCode: 535 }))
    },
    onRcptTo(address, _session, callback) {
      if (options.refuse?.includes(address.address) === true) {
        callback(Object.assign(new Error('No such mailbox'), { responseCode: 550 }))
        return
      }
      callback()
    },
    onData(stream, session, callback) {
      const chunks: Buffer[] = []
      stream.on('data', (chunk: Buffer) => { chunks.push(chunk) })
      stream.on('end', () => {
        const decoded = decodeMessage(Buffer.concat(chunks).toString('utf8'))
        const from = session.envelope.mailFrom
        messages.push({
          from: from === false ? '' : from.address,
          to: session.envelope.rcptTo.map(recipient => recipient.address),
          secure: session.secure,
          user: typeof session.user === 'string' ? session.user : undefined,
          ...decoded,
        })
        callback()
      })
    },
  }
  const server = new SMTPServer(settings)
  server.server.on('connection', () => { connections += 1 })
  await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve) })
  onTestFinished(() => new Promise<void>((resolve) => { server.close(resolve) }))
  return { port: (server.server.address() as AddressInfo).port, messages, connections: () => connections }
}
