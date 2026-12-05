/** The value rules the Host schema and the settings page share. Free of runtime dependencies, so both planes load it. */

/** The grammar of a wiki id: a letter, then up to 63 letters, digits, `_`, or `-`. */
export const WIKI_ID = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/u

/** The bounds and default of each limit. */
export const LIMITS = {
  timeoutMs: { min: 1_000, max: 120_000, default: 15_000 },
  maxContentChars: { min: 1_000, max: 1_000_000, default: 40_000 },
  searchLimit: { min: 1, max: 50, default: 10 },
} as const

/** One limit's name. */
export type WikiLimit = keyof typeof LIMITS

const FORM = 'such as http://wiki.intranet/w/api.php'

/**
 * Check an `api.php` address.
 * @param value - the address as configured or typed.
 * @returns why the address is unusable, or `undefined` for an absolute http(s) URL of an `api.php` without credentials,
 * query, or fragment.
 */
export function apiUrlProblem(value: string): string | undefined {
  const url = URL.parse(value)
  if (url === null || (url.protocol !== 'http:' && url.protocol !== 'https:')) {
    return `apiUrl must be the absolute http(s) URL of the wiki's api.php, ${FORM}; got ${JSON.stringify(value)}`
  }
  if (url.username !== '' || url.password !== '') return 'apiUrl must not contain a user name or password; the wiki tools read public wikis without signing in'
  if (url.search !== '' || url.hash !== '') return `apiUrl must not contain a query or fragment, ${FORM}`
  if (!url.pathname.endsWith('/api.php')) return `apiUrl must name the wiki's api.php endpoint, ${FORM}; got ${JSON.stringify(value)}`
  return undefined
}
