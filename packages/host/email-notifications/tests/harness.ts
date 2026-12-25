/** Test helpers: temporary directories, a credential document, volatile config writes, storage, and live Sessions. */
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context, type Volatile } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import { MemorySessionDataService } from '@deepseek-ai/dsh-agent-loop-testkit'
import type { AssistantMessage, Session } from '@deepseek-ai/dsh-session'
import Projections from '@deepseek-ai/dsh-session-projection'
import SessionStore from '@deepseek-ai/dsh-session-store'
import Storage from '@deepseek-ai/dsh-storage'
import * as StorageDomain from '@deepseek-ai/dsh-storage-domain'
import * as StorageJson from '@deepseek-ai/dsh-storage-json'
import { onTestFinished } from 'vitest'

/**
 * A temporary directory removed when the test finishes.
 * @param prefix - directory name prefix.
 * @returns the directory path.
 */
export async function temporaryDirectory(prefix: string): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), prefix))
  onTestFinished(() => rm(root, { recursive: true, force: true }))
  return root
}

/**
 * Write a local credential document holding the given references.
 * @param root - directory receiving `credentials.yaml`.
 * @param refs - reference names and values.
 * @returns the document path.
 */
export async function credentialDocument(root: string, refs: Record<string, string>): Promise<string> {
  const path = join(root, 'credentials.yaml')
  await writeFile(path, ['version: 1', 'refs:', ...Object.entries(refs).map(([name, value]) => `  ${name}: ${JSON.stringify(value)}`), ''].join('\n'), { mode: 0o600 })
  return path
}

/**
 * Replace a volatile config value the way the configuration runtime does after a settings write.
 * @param ref - the volatile reference.
 * @param value - the new value.
 */
export function writeVolatile<T>(ref: Volatile<T>, value: T): void {
  const write: unknown = Reflect.get(ref, Symbol.for('cosmokit.volatile.write'))
  if (typeof write !== 'function') throw new Error('not a writable volatile reference')
  Reflect.apply(write, ref, [Object.freeze(value)])
}

/**
 * Mount the JSON storage stack under `root` on a context.
 * @param ctx - the context.
 * @param root - storage directory.
 */
export async function mountStorage(ctx: Context, root: string): Promise<void> {
  await ctx.plugin(Storage)
  await ctx.plugin(StorageJson, { root: join(root, 'storage') })
  await ctx.plugin(StorageDomain, { backend: 'json' })
}

/**
 * Mount the Session store, in-memory Session data, and projections on a context.
 * @param ctx - the context.
 */
export async function mountSessions(ctx: Context): Promise<void> {
  await ctx.plugin(SessionStore)
  await ctx.plugin(MemorySessionDataService)
  await ctx.plugin(Projections)
}

/**
 * A root Context disposed when the test finishes.
 * @returns the Context.
 */
export function rootContext(): Context {
  const ctx = new Context()
  onTestFinished(() => ctx.fiber.dispose())
  return ctx
}

let messages = 0

/** One block of an assistant message. */
type AssistantBlock = AssistantMessage['content'][number]

/**
 * Append one assistant message to a live Session.
 * @param session - the Session.
 * @param turn - the turn the message belongs to.
 * @param content - the message's blocks, a string standing for a text block; none for a message without content.
 */
export function appendAssistant(session: Session, turn: number, content: readonly (string | AssistantBlock)[]): void {
  messages += 1
  session.append('assistant/message', {
    turn, step: 1, stream: [],
    message: {
      role: 'assistant', id: brandString<AssistantMessage['id']>(`assistant-${String(messages)}`), source: { kind: 'model', provider: 'test', model: 'test' },
      content: content.map((block): AssistantBlock => typeof block === 'string' ? { type: 'text', text: block } : block),
    },
  }, { surfaceOp: 'append' })
}
