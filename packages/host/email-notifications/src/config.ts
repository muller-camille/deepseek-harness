/** Result-email policy: the Config schema, its enabling requirement, and the SMTP settings a request reads. */

import type { Volatile } from '@deepseek-ai/cordis'
import Schema from '@deepseek-ai/schemastery'
import {
  ADDRESS_PATTERN, CREDENTIAL_REF_PATTERN, HOST_PATTERN, LINK_BASE_URL_PATTERN, SMTP_SECURITY, type SmtpSecurity,
} from './patterns.ts'

export type { SmtpSecurity } from './patterns.ts'

/** Result-email policy; the volatile fields can be edited in Settings and apply without a restart. */
export interface Config {
  /** Whether conversations switched on email their turn results; while false nothing is sent. @default false */
  readonly enabled: Volatile<boolean>
  /** SMTP server host name or IP address; required while enabled. */
  readonly host: Volatile<string | undefined>
  /** SMTP server port. @default 587 */
  readonly port: Volatile<number>
  /**
   * `starttls` upgrades the connection before anything is sent and fails when the server cannot; `tls` connects with
   * TLS from the start; `none` never encrypts, for a relay on the same computer or a trusted network. @default 'starttls'
   */
  readonly security: Volatile<SmtpSecurity>
  /** Account to sign in to the server with; no sign-in when absent. */
  readonly username: Volatile<string | undefined>
  /** Credential reference holding the account's password, read only when `username` is set. @default 'SMTP_PASSWORD' */
  readonly passwordEnv: Volatile<string>
  /** Sender address; required while enabled. */
  readonly from: Volatile<string | undefined>
  /**
   * Default recipient addresses: the list a conversation's recipients dialog starts with, the recipients of a
   * conversation switched on without its own list, and the recipients of the test email. @default []
   */
  readonly to: Volatile<string[]>
  /** The address users open Harness at; emails link to it when set. */
  readonly linkBaseUrl: Volatile<string | undefined>
  /** Budget for connecting to the server and for each SMTP exchange, in milliseconds. @default 30000 */
  readonly timeoutMs: number
  /** Most characters of answer or error text one email carries; longer text is cut and marked. @default 20000 */
  readonly maxAnswerChars: number
  /**
   * Most bytes of delivered files one email attaches, before the encoding that grows them by a third; a file that does
   * not fit in what is left is listed instead. 0 attaches no file. @default 7340032
   */
  readonly maxAttachmentBytes: number
}

/** The SMTP fields that `enabled: true` requires. */
export const REQUIRED_WHEN_ENABLED = ['host', 'from'] as const

/** One field that `enabled: true` requires. */
export type RequiredField = typeof REQUIRED_WHEN_ENABLED[number]

/** The server, account, and addresses one delivery uses, read at the call; `to` holds the default recipients. */
export interface SmtpSettings {
  readonly host: string
  readonly port: number
  readonly security: SmtpSecurity
  /** Account to sign in with, or undefined to send without signing in. */
  readonly username: string | undefined
  readonly passwordEnv: string
  readonly from: string
  readonly to: readonly string[]
  readonly timeoutMs: number
}

/**
 * The fields an enabled policy lacks.
 * @param config - resolved policy.
 * @returns the missing field names; empty while emails are off or the policy is complete.
 */
export function missingFields(config: Config): RequiredField[] {
  if (!config.enabled.get()) return []
  return REQUIRED_WHEN_ENABLED.filter(field => config[field].get() === undefined)
}

/**
 * The SMTP settings of a policy that names a server and a sender, whether or not emails are on.
 * @param config - resolved policy.
 * @returns the settings read now, with the default recipients, possibly none; undefined while the server or the
 * sender is missing.
 */
export function smtpSettings(config: Config): SmtpSettings | undefined {
  const host = config.host.get()
  const from = config.from.get()
  if (host === undefined || from === undefined) return undefined
  return {
    host, port: config.port.get(), security: config.security.get(), username: config.username.get(),
    passwordEnv: config.passwordEnv.get(), from, to: [...config.to.get()], timeoutMs: config.timeoutMs,
  }
}

/**
 * The SMTP settings of an enabled, complete policy.
 * @param config - resolved policy.
 * @returns the settings read now, or undefined while emails are off.
 */
export function activeSettings(config: Config): SmtpSettings | undefined {
  return config.enabled.get() ? smtpSettings(config) : undefined
}

const fields = Schema.object({
  enabled: Schema.boolean().default(false).volatile(),
  host: Schema.string().pattern(HOST_PATTERN).volatile(),
  port: Schema.natural().min(1).max(65_535).default(587).volatile(),
  security: Schema.union([...SMTP_SECURITY]).default('starttls').volatile(),
  username: Schema.string().min(1).volatile(),
  passwordEnv: Schema.string().role('credential-ref').pattern(CREDENTIAL_REF_PATTERN).default('SMTP_PASSWORD').volatile(),
  from: Schema.string().pattern(ADDRESS_PATTERN).volatile(),
  to: Schema.array(Schema.string().pattern(ADDRESS_PATTERN)).default([]).volatile(),
  linkBaseUrl: Schema.string().pattern(LINK_BASE_URL_PATTERN).volatile(),
  timeoutMs: Schema.natural().min(1000).max(600_000).default(30_000),
  maxAnswerChars: Schema.natural().min(1).max(1_000_000).default(20_000),
  maxAttachmentBytes: Schema.natural().max(64 * 1024 * 1024).default(7 * 1024 * 1024),
})

// Schemastery has no cross-field rule, so the requirement wraps the Standard Schema validation that Cordis runs for
// Loader activation, volatile updates, and the configuration editor's check before it persists a Settings write. The
// property is not enumerable, so serialized form schemas omit it.
/* jscpd:ignore-start -- every config with a cross-field rule wraps validation this way; Schemastery offers no refinement to share. */
const fieldValidation = fields['~standard']
Object.defineProperty(fields, '~standard', {
  value: {
    ...fieldValidation,
    validate(value: unknown): ReturnType<typeof fieldValidation.validate> {
      const result = fieldValidation.validate(value)
      if (result instanceof Promise || result.issues !== undefined) return result
      const missing = missingFields(result.value as Config)
      if (missing.length === 0) return result
      return { issues: [{ message: `result emails cannot be enabled without ${missing.join(', ')}`, path: ['enabled'] }] }
    },
  },
})
/* jscpd:ignore-end */

/**
 * Validate result-email policy. Validation through the Standard Schema interface, which Cordis uses, also refuses
 * `enabled: true` while `host` or `from` is absent; calling the schema directly checks the fields alone.
 */
export const Config = fields
