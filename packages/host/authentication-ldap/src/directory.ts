/**
 * Directory check for one sign-in: bind as the service account, find exactly one entry with the user filter, then
 * bind as that entry with the user's password. Each check opens its own connection and unbinds it afterwards.
 */

/** Directory settings one check reads. */
export interface DirectorySettings {
  /** `ldap://host[:port]` or `ldaps://host[:port]`. */
  readonly url: string
  /** Upgrade an `ldap://` connection with StartTLS before any bind. */
  readonly startTls: boolean
  /** Distinguished name of the read-only service account. */
  readonly bindDn: string
  /** The service account's password. */
  readonly bindPassword: string
  /** Search base for user entries. */
  readonly baseDn: string
  /** Filter with `{username}` where the escaped username goes, such as `(uid={username})`. */
  readonly userFilter: string
  /** Budget for connecting and for each operation, in milliseconds. */
  readonly timeoutMs: number
}

/** Outcome of one check. */
export type DirectoryVerdict =
  | { readonly kind: 'accepted'; readonly dn: string }
  | { readonly kind: 'rejected' }
  | { readonly kind: 'unavailable'; readonly reason: string }

/**
 * Escape a value for an LDAP search filter (RFC 4515).
 * @param value - raw text.
 * @returns the text with `\`, `*`, `(`, `)`, and NUL written as hexadecimal escapes.
 */
export function escapeFilterValue(value: string): string {
  return value.replace(/[\\*()\0]/gu, character => `\\${character.charCodeAt(0).toString(16).padStart(2, '0')}`)
}

/**
 * Build the search filter for one username.
 * @param template - configured filter with one or more `{username}` placeholders.
 * @param username - the submitted username.
 * @returns the filter with every placeholder replaced by the escaped username.
 */
export function userFilterFor(template: string, username: string): string {
  return template.replaceAll('{username}', escapeFilterValue(username))
}

/**
 * Check one username and password against the directory. An empty password is rejected before any connection,
 * because a simple bind with an empty password is an unauthenticated bind that many servers accept.
 * @param settings - current directory settings.
 * @param username - the submitted username.
 * @param password - the submitted password.
 * @returns accepted with the entry's DN, rejected for a wrong password or no single matching entry, or unavailable
 *   when the directory cannot be reached or refuses the service account.
 */
export async function verifyCredentials(settings: DirectorySettings, username: string, password: string): Promise<DirectoryVerdict> {
  if (password === '') return { kind: 'rejected' }
  // Loaded per check, so the plugin loads where ldapts cannot, such as the Web preview's worker without node:assert.
  const { Client, InvalidCredentialsError } = await import('ldapts')
  const client = new Client({ url: settings.url, timeout: settings.timeoutMs, connectTimeout: settings.timeoutMs })
  try {
    if (settings.startTls) await client.startTLS()
    try {
      await client.bind(settings.bindDn, settings.bindPassword)
    } catch (error: unknown) {
      if (error instanceof InvalidCredentialsError) return { kind: 'unavailable', reason: 'the directory refused the service account' }
      throw error
    }
    // With a size limit, ldapts returns the entries received so far instead of failing on sizeLimitExceeded.
    const { searchEntries } = await client.search(settings.baseDn, {
      scope: 'sub', filter: userFilterFor(settings.userFilter, username), sizeLimit: 2, attributes: ['dn'],
    })
    const [entry, ...others] = searchEntries
    if (entry === undefined || others.length > 0) return { kind: 'rejected' }
    try {
      await client.bind(entry.dn, password)
    } catch (error: unknown) {
      if (error instanceof InvalidCredentialsError) return { kind: 'rejected' }
      throw error
    }
    return { kind: 'accepted', dn: entry.dn }
  } catch (error: unknown) {
    return { kind: 'unavailable', reason: String(error) }
  } finally {
    /* v8 ignore next 4 -- ldapts rejects an unbind only when its socket fails mid-write, which no test provokes reliably. */
    await client.unbind().catch((error: unknown) => {
      // The check's verdict is settled; a failed unbind only leaves a connection the server closes.
      void error
    })
  }
}
