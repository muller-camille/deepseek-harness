/** Test helpers: a real storage stack in a temporary directory and small event builders. */
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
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
 * A root Context with the JSON storage stack under `root`, disposed when the test finishes.
 * @param root - storage directory.
 * @returns the Context.
 */
export async function storageContext(root: string): Promise<Context> {
  const ctx = new Context()
  onTestFinished(() => ctx.fiber.dispose())
  await ctx.plugin(Storage)
  await ctx.plugin(StorageJson, { root: join(root, 'storage') })
  await ctx.plugin(StorageDomain, { backend: 'json' })
  return ctx
}
