/** Locale namespace owned by the LDAP sign-in browser plugin. */
export const NS = 'authentication-ldap'

/** English LDAP sign-in strings. */
export const en = {
  'signOut': 'Sign out',
  'signedInAs': 'Signed in as {username}',
  'settings.title': 'LDAP sign-in',
  'settings.intro': 'Let listed directory users sign in to the Web UI with their username and password.',
  'settings.enabled': 'Enable LDAP sign-in',
  'settings.enabled.hint': 'A browser without a session opens the sign-in page. The token link keeps working.',
  'settings.url': 'Directory URL',
  'settings.url.hint': 'ldap://host:389 or ldaps://host:636',
  'settings.startTls': 'Use StartTLS',
  'settings.startTls.hint': 'Encrypt an ldap:// connection before any password is sent.',
  'settings.bindDn': 'Service account DN',
  'settings.bindPassword': 'Service account password',
  'settings.bindPassword.hint': 'Saved in the credential store under the name below. Leave empty to keep the saved password.',
  'settings.bindPassword.stored': 'Saved',
  'settings.bindPassword.missing': 'Not saved',
  'settings.bindPasswordEnv': 'Password credential name',
  'settings.bindPasswordEnv.hint': 'The name the password is saved and read under, such as LDAP_BIND_PASSWORD.',
  'settings.baseDn': 'Search base',
  'settings.userFilter': 'User filter',
  'settings.userFilter.hint': '{username} is replaced by the escaped username, as in (uid={username}).',
  'settings.allowedUsers': 'Allowed users',
  'settings.allowedUsers.hint': 'Usernames that may sign in, separated by commas. Removing a user signs that user out.',
  'settings.timeoutMs': 'Timeout in milliseconds',
  'settings.invalid': 'Enter a valid value.',
  'settings.required': 'Required to enable LDAP sign-in.',
  'settings.overridden': 'Changed',
  'settings.reset': 'Reset',
  'settings.unavailable': 'LDAP sign-in settings are not available.',
  'settings.readOnly': 'These settings are read-only.',
  'settings.saveFailed': 'The settings were not saved.',
  'settings.save': 'Save',
  'settings.saving': 'Saving...',
} as const

/** Stable keys of the LDAP sign-in dictionaries. */
export type LdapKey = keyof typeof en
