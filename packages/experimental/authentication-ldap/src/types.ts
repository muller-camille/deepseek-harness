/** Wire types shared by the LDAP sign-in Host routes and the browser plugin. */

/** The signed-in user of the requesting browser. */
export interface LdapSessionInfo {
  /** Normalized username, or null when the browser is signed in another way, such as the token link. */
  readonly username: string | null
}
