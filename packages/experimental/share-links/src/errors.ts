/** Classification of Node filesystem failures by their `code`. */

/**
 * The `code` string of a Node system error.
 * @param error - any rejection.
 * @returns the code, or undefined when the value carries no string code.
 */
export function fsErrorCode(error: unknown): string | undefined {
  if (!(error instanceof Error) || !('code' in error) || typeof error.code !== 'string') return undefined
  return error.code
}

/**
 * Whether a filesystem call failed because the path, or a directory on it, does not exist.
 * @param error - any rejection.
 * @returns true for `ENOENT` and `ENOTDIR`.
 */
export function isMissingPath(error: unknown): boolean {
  const code = fsErrorCode(error)
  return code === 'ENOENT' || code === 'ENOTDIR'
}

/**
 * Whether an open with `O_NOFOLLOW` failed because the final component is a symbolic link.
 * @param error - any rejection.
 * @returns true for `ELOOP`, and for `EMLINK`, which FreeBSD reports instead.
 */
export function isLinkRefusal(error: unknown): boolean {
  const code = fsErrorCode(error)
  return code === 'ELOOP' || code === 'EMLINK'
}
