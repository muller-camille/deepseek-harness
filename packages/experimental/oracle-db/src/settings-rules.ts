/** The value rules the Host schema and the settings page share. Free of runtime dependencies, so both planes load it. */

/** The grammar of a database id: a letter, then up to 63 letters, digits, `_`, or `-`. */
export const DATABASE_ID = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/u

/** The grammar of a credential reference. */
export const CREDENTIAL_REF = /^[A-Za-z_][A-Za-z0-9_]*$/u

/** The bounds and default of each limit. */
export const LIMITS = {
  maxRows: { min: 1, max: 10_000, default: 200 },
  queryTimeoutMs: { min: 1_000, max: 600_000, default: 60_000 },
  poolMax: { min: 1, max: 16, default: 2 },
  maxCellChars: { min: 32, max: 100_000, default: 1_000 },
  maxOutputChars: { min: 1_000, max: 1_000_000, default: 50_000 },
} as const

/** One limit's name. */
export type OracleLimit = keyof typeof LIMITS

/**
 * The credential reference the settings page fills in for a database added there, until the user edits it.
 * @param id - the database id as typed.
 * @returns `ORACLE_<ID>_PASSWORD`, with characters a reference cannot hold replaced by `_`.
 */
export function suggestedPasswordEnv(id: string): string {
  return `ORACLE_${id.toUpperCase().replace(/[^A-Z0-9_]/gu, '_')}_PASSWORD`
}
