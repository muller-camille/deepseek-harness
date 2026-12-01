/**
 * Live file and folder serving for share links, confined to the shared path. Request segments are decoded once; a
 * segment that is empty after decoding, names a hidden entry (a leading `.`, which also excludes `.` and `..`), or
 * contains a separator or NUL is refused. The resolved real path must stay inside the shared folder's real path and
 * must not pass through a hidden entry, so a symbolic link cannot reach outside the share or into a hidden entry,
 * and the shared path must still be its own real path. Only regular files and directories are served; the file
 * is opened without following a final symbolic link and checked again on the open descriptor before any byte is read.
 */

import { constants, type Dirent } from 'node:fs'
import { open, readdir, realpath, stat } from 'node:fs/promises'
import { basename, extname, join, relative, sep } from 'node:path'
import { Readable } from 'node:stream'
import mime from 'mime-types'
import { isLinkRefusal, isMissingPath } from './errors.ts'

/** One served path: a regular file or a directory inside the share. */
export type SharedEntry =
  | { readonly kind: 'file'; readonly path: string }
  | { readonly kind: 'directory'; readonly path: string }

/** Bytes sniffed to decide whether a file without a displayable media type is text. */
const SNIFF_BYTES = 8192

/** Media types browsers display in place; other types are served as text when their bytes are UTF-8 text. */
const DISPLAYED_TYPES = new RegExp([
  String.raw`^(?:text/(?:plain|html|css|javascript|xml)`,
  String.raw`image/|audio/|video/(?!mp2t)|font/`,
  String.raw`application/(?:pdf|json|xml|wasm|javascript))`,
].join('|'), 'u')

/**
 * Decode request path segments after the share id.
 * @param rest - path text after `/share/<id>/`.
 * @returns the decoded segments, or undefined when a segment is malformed, hidden, or contains a separator.
 */
export function decodeSegments(rest: string): string[] | undefined {
  const segments: string[] = []
  for (const raw of rest.split('/')) {
    if (raw === '') continue
    let segment: string
    try {
      segment = decodeURIComponent(raw)
    } catch (error: unknown) {
      if (error instanceof URIError) return undefined
      throw error
    }
    if (segment === '' || segment.startsWith('.') || /[/\\\0]/u.test(segment)) return undefined
    segments.push(segment)
  }
  return segments
}

/**
 * Whether a path is its own real path, so a share created on it still names the same file or folder.
 * @param path - the stored real path.
 * @returns false when the path is gone or now resolves elsewhere.
 */
async function isOwnRealPath(path: string): Promise<boolean> {
  try {
    return await realpath(path) === path
  } catch (error: unknown) {
    if (isMissingPath(error)) return false
    throw error
  }
}

/**
 * Resolve request segments inside a shared folder.
 * @param root - the shared folder's real path at creation.
 * @param segments - decoded request segments.
 * @returns the file or directory, or undefined when it is absent, hidden, outside the share, or another kind.
 */
export async function resolveInFolder(root: string, segments: readonly string[]): Promise<SharedEntry | undefined> {
  if (!await isOwnRealPath(root)) return undefined
  let real: string
  try {
    real = await realpath(join(root, ...segments))
  } catch (error: unknown) {
    if (isMissingPath(error)) return undefined
    throw error
  }
  if (real !== root) {
    const inside = relative(root, real)
    if (!real.startsWith(root.endsWith(sep) ? root : `${root}${sep}`)) return undefined
    if (inside.split(sep).some(part => part.startsWith('.'))) return undefined
  }
  return entryOf(real)
}

/**
 * Resolve a shared file.
 * @param path - the shared file's real path at creation.
 * @returns the file, or undefined when it is gone, replaced by a link, or no longer a regular file.
 */
export async function resolveFile(path: string): Promise<SharedEntry | undefined> {
  if (!await isOwnRealPath(path)) return undefined
  const entry = await entryOf(path)
  return entry?.kind === 'file' ? entry : undefined
}

async function entryOf(path: string): Promise<SharedEntry | undefined> {
  const info = await stat(path)
  if (info.isFile()) return { kind: 'file', path }
  if (info.isDirectory()) return { kind: 'directory', path }
  return undefined
}

/** A shared file opened for one response. */
export interface OpenedFile {
  /** Media type for the response. */
  readonly contentType: string
  readonly size: number
  /** The file's bytes; cancelling the stream closes the file. */
  readonly body: ReadableStream<Uint8Array>
}

/**
 * Open a regular file for one response. The media type comes from the extension; a type browsers do not display in
 * place becomes `text/plain` when the first bytes hold no NUL and decode as UTF-8.
 * @param path - the resolved file path.
 * @returns the opened file, or undefined when the path is no longer a regular file.
 */
export async function openFile(path: string): Promise<OpenedFile | undefined> {
  // Windows defines neither flag, and bitwise OR reads the undefined constant as 0: there, the realpath check before
  // opening is the only link check.
  const flags = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK
  let handle: Awaited<ReturnType<typeof open>>
  try {
    handle = await open(path, flags)
  } catch (error: unknown) {
    if (isMissingPath(error) || isLinkRefusal(error)) return undefined
    throw error
  }
  try {
    const info = await handle.stat()
    if (!info.isFile()) {
      await handle.close()
      return undefined
    }
    const typed = mime.contentType(basename(path))
    let contentType = typed === false ? 'application/octet-stream' : typed
    if (!DISPLAYED_TYPES.test(contentType)) {
      const head = Buffer.alloc(Math.min(SNIFF_BYTES, info.size))
      const { bytesRead } = await handle.read(head, 0, head.length, 0)
      if (isUtf8Text(head.subarray(0, bytesRead), bytesRead < info.size)) contentType = 'text/plain; charset=utf-8'
    }
    const body = Readable.toWeb(handle.createReadStream({ start: 0 })) as ReadableStream<Uint8Array>
    return { contentType, size: info.size, body }
  } catch (error: unknown) {
    await handle.close()
    throw error
  }
}

/**
 * Whether sniffed bytes are UTF-8 text: no NUL byte and valid UTF-8, allowing one sequence cut at the end of a
 * partial read.
 */
function isUtf8Text(bytes: Buffer, partial: boolean): boolean {
  if (bytes.includes(0)) return false
  const decoder = new TextDecoder('utf-8', { fatal: true })
  try {
    decoder.decode(bytes, { stream: partial })
    return true
  } catch (error: unknown) {
    if (error instanceof TypeError) return false
    throw error
  }
}

/** One visible entry of a folder listing. */
export interface ListingEntry {
  readonly name: string
  readonly directory: boolean
  /** Byte size of a file; absent for a directory. */
  readonly size?: number
}

/**
 * List a shared directory: visible entries, directories first, then by name; hidden entries, entries that no
 * longer resolve, and entries other than files and directories are omitted.
 * @param path - the resolved directory path.
 * @param limit - most entries returned.
 * @returns the entries and how many visible entries the limit left out.
 */
export async function listDirectory(path: string, limit: number): Promise<{ entries: ListingEntry[]; omitted: number }> {
  const visible = (await readdir(path, { withFileTypes: true })).filter((entry: Dirent) => !entry.name.startsWith('.'))
  const entries: ListingEntry[] = []
  for (const entry of visible) {
    let info: Awaited<ReturnType<typeof stat>>
    try {
      info = await stat(join(path, entry.name))
    } catch (error: unknown) {
      if (isMissingPath(error)) continue
      throw error
    }
    if (info.isDirectory()) entries.push({ name: entry.name, directory: true })
    else if (info.isFile()) entries.push({ name: entry.name, directory: false, size: info.size })
  }
  entries.sort((a, b) => Number(b.directory) - Number(a.directory) || a.name.localeCompare(b.name))
  return { entries: entries.slice(0, limit), omitted: Math.max(0, entries.length - limit) }
}

/**
 * Whether a file name is a Markdown document the share renders as a page.
 * @param path - file path or name.
 * @returns true for `.md` and `.markdown`.
 */
export function isMarkdown(path: string): boolean {
  const extension = extname(path).toLowerCase()
  return extension === '.md' || extension === '.markdown'
}
