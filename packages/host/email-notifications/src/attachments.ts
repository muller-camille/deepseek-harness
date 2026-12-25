/**
 * The files a turn delivered, read for attaching. Each recorded path is read through the workspace file service, the
 * same view the Web UI opens a delivered file through, and nothing else is read. Files are attached in delivery order
 * while they fit in the byte limit; every other file is reported with the reason it was not attached.
 */

import type { WorkspaceFileScope, WorkspaceFiles } from '@deepseek-ai/dsh-api-workspace-files'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { EmailAttachment } from './message.ts'

/** The workspace file reads attaching uses. */
export type DeliveredFileReader = Pick<WorkspaceFiles, 'scopeOf' | 'stat' | 'readBytes'>

/** One delivered file as its email reports it; `bytes` is its size when known. */
export type DeliveredFileOutcome =
  | { readonly kind: 'attached'; readonly name: string; readonly bytes: number }
  /** The file does not fit in what is left of the attachment limit. */
  | { readonly kind: 'too-large'; readonly name: string; readonly bytes: number | undefined }
  /** The attachment limit is 0, so no file is read. */
  | { readonly kind: 'off'; readonly name: string }
  /** The path no longer names a regular file. */
  | { readonly kind: 'missing'; readonly name: string }
  | { readonly kind: 'unreadable'; readonly name: string; readonly reason: string }
  /** No workspace file service is mounted, or the conversation's workspace is unknown. */
  | { readonly kind: 'unavailable'; readonly name: string }

/** The attachments of one email and the outcome of every delivered file. */
export interface DeliveredFiles {
  readonly attachments: readonly EmailAttachment[]
  readonly outcomes: readonly DeliveredFileOutcome[]
}

/**
 * The last segment of a recorded path.
 * @param path - slash- or backslash-separated path.
 * @returns the file name, or the whole path when it has no separator.
 */
export function fileName(path: string): string {
  return path.slice(Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1)
}

function codeOf(error: unknown): unknown {
  return error instanceof Error && 'code' in error ? error.code : undefined
}

/**
 * Classify a failed stat or read by the workspace file service's error code. A file over the service's own read cap
 * grew after its size was read, so that size is not reported.
 */
function failure(error: unknown, name: string): DeliveredFileOutcome {
  const code = codeOf(error)
  if (code === 'workspace-file/not-found' || code === 'workspace-file/not-regular-file') return { kind: 'missing', name }
  if (code === 'workspace-file/too-large') return { kind: 'too-large', name, bytes: undefined }
  return { kind: 'unreadable', name, reason: error instanceof Error ? error.message : String(error) }
}

/**
 * Read the delivered files that fit in the limit.
 * @param reader - the workspace file service, or undefined when none is mounted.
 * @param sessionId - the conversation whose workspace the paths belong to.
 * @param paths - the recorded paths, in delivery order.
 * @param limit - most bytes of all attachments together; 0 reads no file.
 * @param signal - cancels the reads.
 * @returns the attachments and one outcome per path, in order.
 */
export async function readDelivered(
  reader: DeliveredFileReader | undefined, sessionId: SessionId, paths: readonly string[], limit: number, signal: AbortSignal,
): Promise<DeliveredFiles> {
  const none = (outcome: (name: string) => DeliveredFileOutcome): DeliveredFiles => ({
    attachments: [], outcomes: paths.map(path => outcome(fileName(path))),
  })
  if (limit === 0) return none(name => ({ kind: 'off', name }))
  if (reader === undefined || paths.length === 0) return none(name => ({ kind: 'unavailable', name }))
  let scope: WorkspaceFileScope | undefined
  try {
    scope = await reader.scopeOf(sessionId, signal)
  } catch (error: unknown) {
    return none(name => failure(error, name))
  }
  if (scope === undefined) return none(name => ({ kind: 'unavailable', name }))
  const attachments: EmailAttachment[] = []
  const outcomes: DeliveredFileOutcome[] = []
  let left = limit
  for (const path of paths) {
    const name = fileName(path)
    try {
      const { bytes } = await reader.stat(scope, path, signal)
      if (bytes !== undefined && bytes > left) {
        outcomes.push({ kind: 'too-large', name, bytes })
        continue
      }
      const { data } = await reader.readBytes(scope, path, {}, signal)
      // The file can grow between the stat and the read.
      if (data.length > left) {
        outcomes.push({ kind: 'too-large', name, bytes: data.length })
        continue
      }
      left -= data.length
      attachments.push({ filename: name, content: data })
      outcomes.push({ kind: 'attached', name, bytes: data.length })
    } catch (error: unknown) {
      outcomes.push(failure(error, name))
    }
  }
  return { attachments, outcomes }
}
