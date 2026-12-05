/** The Oracle databases the tools query and the limits every call shares: the Config schema and its cross-field rules. */

import type { Volatile } from '@deepseek-ai/cordis'
import Schema from '@deepseek-ai/schemastery'
import { CREDENTIAL_REF, DATABASE_ID, LIMITS, type OracleLimit } from './settings-rules.ts'

/** One database the tools can query. */
export interface OracleDatabaseConfig {
  /** Name the model passes as `database`: a letter, then letters, digits, `_`, or `-`; unique within `databases`. */
  readonly id: string
  /** What the database holds, shown to the model beside its id. */
  readonly description?: string
  /** Easy Connect string such as `dbhost:1521/ORCLPDB1`, or a full connect descriptor. */
  readonly connectString: string
  /** Database user the tools sign in as; a read-only account is the real write boundary. */
  readonly user: string
  /** Credential reference holding the user's password: a stored credential, else this launch environment variable. */
  readonly passwordEnv: string
}

/** The databases and the limits for each tool call; every field can be edited in Settings and applies without a restart. */
export interface Config {
  /** Databases the tools can query; an empty list registers no tools. @default [] */
  readonly databases: Volatile<readonly OracleDatabaseConfig[]>
  /** Most rows one query or listing returns, and the default for `max_rows`. @default 200 */
  readonly maxRows: Volatile<number>
  /** Limit for each database round trip in milliseconds, applied as the session's `callTimeout`. @default 60000 */
  readonly queryTimeoutMs: Volatile<number>
  /** Most database sessions open at once per database; further queries wait for a free session. @default 2 */
  readonly poolMax: Volatile<number>
  /** Most characters one result cell takes. @default 1000 */
  readonly maxCellChars: Volatile<number>
  /** Most characters one complete tool result takes. @default 50000 */
  readonly maxOutputChars: Volatile<number>
}

function limit(name: OracleLimit) {
  const rule = LIMITS[name]
  return Schema.natural().min(rule.min).max(rule.max).default(rule.default).volatile()
}

const schema = Schema.object({
  databases: Schema.array(Schema.object({
    id: Schema.string().pattern(DATABASE_ID).required(),
    description: Schema.string(),
    connectString: Schema.string().min(1).required(),
    user: Schema.string().min(1).required(),
    passwordEnv: Schema.string().role('credential-ref').pattern(CREDENTIAL_REF).required(),
  })).default([]).volatile(),
  maxRows: limit('maxRows'),
  queryTimeoutMs: limit('queryTimeoutMs'),
  poolMax: limit('poolMax'),
  maxCellChars: limit('maxCellChars'),
  maxOutputChars: limit('maxOutputChars'),
})

/** Fields of one database, which the schema would otherwise ignore at the top level. */
const ENTRY_FIELDS = ['connectString', 'user', 'passwordEnv'] as const

type Issue = { message: string; path: PropertyKey[] }

/**
 * Find the first rule the fields alone cannot express.
 * @param input - the raw config, which the field validation accepted.
 * @param databases - the validated databases.
 * @returns the issue, or `undefined` when the config is usable.
 */
function crossFieldIssue(input: unknown, databases: readonly OracleDatabaseConfig[]): Issue | undefined {
  // An absent config, as the bundle patch inserts the row, validates to the defaults.
  const stray = typeof input === 'object' && input !== null ? ENTRY_FIELDS.find(field => Object.hasOwn(input, field)) : undefined
  if (stray !== undefined) return { message: `${stray} belongs to an entry of databases; list each database there with an id`, path: [stray] }
  for (const [index, database] of databases.entries()) {
    if (databases.findIndex(other => other.id === database.id) !== index) {
      return { message: `databases lists the id ${JSON.stringify(database.id)} more than once`, path: ['databases', index, 'id'] }
    }
  }
  return undefined
}

// Schemastery has no rule across fields or list items, so these rules wrap the Standard Schema validation that Cordis
// runs for Loader activation, volatile updates, and the configuration editor's check before it persists a Settings
// write. The property is not enumerable, so serialized form schemas omit it.
/* jscpd:ignore-start -- every config with a cross-field rule wraps validation this way; Schemastery offers no refinement to share. */
const standard = schema['~standard']
Object.defineProperty(schema, '~standard', {
  value: {
    ...standard,
    validate(value: unknown): ReturnType<typeof standard.validate> {
      const result = standard.validate(value)
      if (result instanceof Promise || result.issues !== undefined) return result
      const issue = crossFieldIssue(value, (result.value as Config).databases.get())
      return issue === undefined ? result : { issues: [issue] }
    },
  },
})
/* jscpd:ignore-end */

/**
 * Validate the databases and limits. Validation through the Standard Schema interface, which Cordis uses, also
 * refuses two databases with the same id and a database field written at the top level; calling the schema directly
 * checks the fields alone.
 */
export const Config = schema
