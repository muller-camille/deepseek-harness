/** LDAP sign-in policy: the Config schema, its enabling requirement, and the directory settings an enabled policy names. */

import type { Volatile } from '@deepseek-ai/cordis'
import Schema from '@deepseek-ai/schemastery'
import type { DirectorySettings } from './directory.ts'

/** LDAP sign-in policy; the volatile fields can be edited in Settings and apply without a restart. */
export interface Config {
  /** Whether LDAP sign-in governs Web access; while false the plugin changes nothing about it. @default false */
  readonly enabled: Volatile<boolean>
  /** Directory server, `ldap://host[:port]` or `ldaps://host[:port]`; required while enabled. */
  readonly url: Volatile<string | undefined>
  /** Upgrade an `ldap://` connection with StartTLS before any password is sent. @default false */
  readonly startTls: Volatile<boolean>
  /** Distinguished name of the read-only service account that searches for users; required while enabled. */
  readonly bindDn: Volatile<string | undefined>
  /** Credential reference holding the service account's password. @default 'LDAP_BIND_PASSWORD' */
  readonly bindPasswordEnv: Volatile<string>
  /** Search base for user entries; required while enabled. */
  readonly baseDn: Volatile<string | undefined>
  /** Search filter with `{username}` placeholders. @default '(uid={username})' */
  readonly userFilter: Volatile<string>
  /** Usernames that may sign in, compared without regard to case. */
  readonly allowedUsers: Volatile<string[]>
  /** Budget for connecting to the directory and for each operation, in milliseconds. @default 10000 */
  readonly timeoutMs: Volatile<number>
  /** Delay before answering a failed sign-in, in milliseconds. @default 1000 */
  readonly failureDelayMs: number
  /** Absolute session lifetime in days. @default 30 */
  readonly cookieMaxAgeDays: number
}

/** The directory fields that `enabled: true` requires. */
export const REQUIRED_WHEN_ENABLED = ['url', 'bindDn', 'baseDn'] as const

/**
 * The directory fields an enabled policy lacks.
 * @param config - resolved policy.
 * @returns the missing field names; empty while sign-in is off or the policy is complete.
 */
export function missingDirectoryFields(config: Config): string[] {
  if (!config.enabled.get()) return []
  return REQUIRED_WHEN_ENABLED.filter(field => config[field].get() === undefined)
}

/**
 * The directory settings of an enabled, complete policy, read at the call.
 * @param config - resolved policy.
 * @returns the settings without the service account's password, or undefined while sign-in is off.
 */
export function activeDirectory(config: Config): Omit<DirectorySettings, 'bindPassword'> | undefined {
  const url = config.url.get()
  const bindDn = config.bindDn.get()
  const baseDn = config.baseDn.get()
  if (!config.enabled.get() || url === undefined || bindDn === undefined || baseDn === undefined) return undefined
  return {
    url, startTls: config.startTls.get(), bindDn, baseDn, userFilter: config.userFilter.get(), timeoutMs: config.timeoutMs.get(),
  }
}

const fields = Schema.object({
  enabled: Schema.boolean().default(false).volatile(),
  url: Schema.string().pattern(/^ldaps?:\/\/[^\s/?#]+\/?$/u).volatile(),
  startTls: Schema.boolean().default(false).volatile(),
  bindDn: Schema.string().min(1).volatile(),
  bindPasswordEnv: Schema.string().role('credential-ref').pattern(/^[A-Za-z_][A-Za-z0-9_]*$/u).default('LDAP_BIND_PASSWORD').volatile(),
  baseDn: Schema.string().min(1).volatile(),
  userFilter: Schema.string().pattern(/^\(.*\{username\}.*\)$/u).default('(uid={username})').volatile(),
  allowedUsers: Schema.array(Schema.string()).default([]).volatile(),
  timeoutMs: Schema.natural().min(1).max(600_000).default(10_000).volatile(),
  failureDelayMs: Schema.natural().max(60_000).default(1000),
  cookieMaxAgeDays: Schema.natural().min(1).max(3650).default(30),
})

// Schemastery has no cross-field rule, so the requirement wraps the Standard Schema validation that Cordis runs for
// Loader activation, volatile updates, and the configuration editor's check before it persists a Settings write. The
// property is not enumerable, so serialized form schemas omit it.
const fieldValidation = fields['~standard']
Object.defineProperty(fields, '~standard', {
  value: {
    ...fieldValidation,
    validate(value: unknown): ReturnType<typeof fieldValidation.validate> {
      const result = fieldValidation.validate(value)
      if (result instanceof Promise || result.issues !== undefined) return result
      const missing = missingDirectoryFields(result.value as Config)
      if (missing.length === 0) return result
      return { issues: [{ message: `LDAP sign-in cannot be enabled without ${missing.join(', ')}`, path: ['enabled'] }] }
    },
  },
})

/**
 * Validate LDAP sign-in policy. Validation through the Standard Schema interface, which Cordis uses, also refuses
 * `enabled: true` while `url`, `bindDn`, or `baseDn` is absent; calling the schema directly checks the fields alone.
 */
export const Config = fields
