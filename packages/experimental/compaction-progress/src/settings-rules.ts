/** The value rules the Host schema and the settings page share. Free of runtime dependencies, so both planes load it. */

/** The grammar of a provider id: any text with a character other than white space. */
export const PROVIDER = /\S/u

/** The grammar of a progress URL: an absolute http(s) URL without a user name, password, or fragment. */
export const PROGRESS_URL = /^https?:\/\/[^\s/?#@]+(?:\/[^\s?#]*)?(?:\?[^\s#]*)?$/iu

/** The grammar of a credential reference: a POSIX identifier. */
export const CREDENTIAL_REF = /^[A-Za-z_][A-Za-z0-9_]*$/u

/** The bounds and default of each timing, in milliseconds. */
export const LIMITS = {
  pollIntervalMs: { min: 500, max: 60_000, default: 5_000 },
  requestTimeoutMs: { min: 100, max: 60_000, default: 5_000 },
} as const

/** One timing's name. */
export type ProgressLimit = keyof typeof LIMITS
