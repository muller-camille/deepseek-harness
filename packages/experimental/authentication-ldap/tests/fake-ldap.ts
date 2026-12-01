/**
 * An in-process LDAP server for tests: it answers simple binds, subtree searches with equality filters, StartTLS
 * (refused), and unbinds over real TCP, using ldapts' own BER codec and request parsers.
 */
import { createServer, type Socket } from 'node:net'
import { BerReader, BerWriter, BindRequest, PresenceFilter, ProtocolOperation, SearchRequest } from 'ldapts'
import { onTestFinished } from 'vitest'

/** One directory entry with a password. */
export interface FakeEntry {
  readonly dn: string
  readonly uid: string
  readonly password: string
  /** Answer this entry's binds with unwillingToPerform, as a locked account. */
  readonly locked?: boolean
}

/** A running fake directory and what it saw. */
export interface FakeDirectory {
  readonly url: string
  /** DNs of every bind, in order. */
  readonly binds: string[]
  /** Filters of every search, in order. */
  readonly searches: string[]
  /** Close the listener and every connection. */
  close(): Promise<void>
}

const SUCCESS = 0
const SIZE_LIMIT_EXCEEDED = 4
const PROTOCOL_ERROR = 2
const INVALID_CREDENTIALS = 49
const NO_SUCH_OBJECT = 32
const UNWILLING_TO_PERFORM = 53

function frameLength(buffer: Buffer): number | undefined {
  if (buffer.length < 2) return undefined
  const first = buffer[1] ?? 0
  if (first < 0x80) return 2 + first
  const count = first & 0x7f
  if (buffer.length < 2 + count) return undefined
  let length = 0
  for (let index = 0; index < count; index += 1) length = length * 256 + (buffer[2 + index] ?? 0)
  return 2 + count + length
}

function send(socket: Socket, messageId: number, write: (writer: BerWriter) => void): void {
  const writer = new BerWriter()
  writer.startSequence()
  writer.writeInt(messageId)
  write(writer)
  writer.endSequence()
  socket.write(writer.buffer)
}

function result(socket: Socket, messageId: number, tag: number, code: number): void {
  send(socket, messageId, (writer) => {
    writer.startSequence(tag)
    writer.writeEnumeration(code)
    writer.writeString('')
    writer.writeString('')
    writer.endSequence()
  })
}

/**
 * Start a fake directory on a loopback port; it closes when the test finishes.
 * @param options - the service account, the user entries, the search base, and an optional delay before every answer.
 * @returns the running directory.
 */
export async function startFakeDirectory(options: {
  readonly service: { readonly dn: string; readonly password: string }
  readonly entries: readonly FakeEntry[]
  readonly answerDelayMs?: number
  /** The only search base that exists; other bases answer noSuchObject. */
  readonly baseDn?: string
}): Promise<FakeDirectory> {
  const binds: string[] = []
  const searches: string[] = []
  const sockets = new Set<Socket>()
  const handle = (socket: Socket, frame: Buffer): void => {
    const reader = new BerReader(frame)
    reader.readSequence()
    const messageId = reader.readInt() ?? 0
    const operation = reader.readSequence()
    if (operation === ProtocolOperation.LDAP_REQ_BIND) {
      const request = new BindRequest({ messageId })
      request.parse(reader, [])
      binds.push(request.dn)
      if (options.entries.some(entry => entry.dn === request.dn && entry.locked === true)) {
        result(socket, messageId, ProtocolOperation.LDAP_RES_BIND, UNWILLING_TO_PERFORM)
        return
      }
      const valid = (request.dn === options.service.dn && request.password === options.service.password)
        || options.entries.some(entry => entry.dn === request.dn && entry.password === request.password && entry.password !== '')
      result(socket, messageId, ProtocolOperation.LDAP_RES_BIND, valid ? SUCCESS : INVALID_CREDENTIALS)
    } else if (operation === ProtocolOperation.LDAP_REQ_SEARCH) {
      const request = new SearchRequest({ messageId, filter: new PresenceFilter({ attribute: 'objectClass' }) })
      request.parse(reader, [])
      const filter = request.filter.toString()
      searches.push(filter)
      if (options.baseDn !== undefined && request.baseDN !== options.baseDn) {
        result(socket, messageId, ProtocolOperation.LDAP_RES_SEARCH, NO_SUCH_OBJECT)
        return
      }
      const matches = options.entries.filter(entry => filter === `(uid=${entry.uid})`)
      const returned = request.sizeLimit > 0 ? matches.slice(0, request.sizeLimit) : matches
      for (const entry of returned) {
        send(socket, messageId, (writer) => {
          writer.startSequence(ProtocolOperation.LDAP_RES_SEARCH_ENTRY)
          writer.writeString(entry.dn)
          writer.startSequence()
          writer.endSequence()
          writer.endSequence()
        })
      }
      result(socket, messageId, ProtocolOperation.LDAP_RES_SEARCH, returned.length < matches.length ? SIZE_LIMIT_EXCEEDED : SUCCESS)
    } else if (operation === ProtocolOperation.LDAP_REQ_EXTENSION) {
      result(socket, messageId, ProtocolOperation.LDAP_RES_EXTENSION, PROTOCOL_ERROR)
    } else {
      socket.end()
    }
  }
  const server = createServer((socket) => {
    sockets.add(socket)
    socket.once('close', () => { sockets.delete(socket) })
    socket.on('error', () => { socket.destroy() })
    let pending = Buffer.alloc(0)
    socket.on('data', (chunk: Buffer) => {
      pending = Buffer.concat([pending, chunk])
      for (let length = frameLength(pending); length !== undefined && pending.length >= length; length = frameLength(pending)) {
        const frame = pending.subarray(0, length)
        pending = pending.subarray(length)
        if (options.answerDelayMs === undefined) handle(socket, frame)
        else setTimeout(() => { if (!socket.destroyed) handle(socket, frame) }, options.answerDelayMs)
      }
    })
  })
  await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve) })
  const address = server.address()
  if (address === null || typeof address === 'string') throw new Error('fake LDAP server has no port')
  const close = (): Promise<void> => new Promise((resolve) => {
    for (const socket of sockets) socket.destroy()
    server.close(() => { resolve() })
  })
  onTestFinished(close)
  return { url: `ldap://127.0.0.1:${String(address.port)}`, binds, searches, close }
}
