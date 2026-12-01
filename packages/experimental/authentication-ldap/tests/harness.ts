/** Test helpers: temporary directories, a credential store, and volatile config writes. */
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Volatile } from '@deepseek-ai/cordis'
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
