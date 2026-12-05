/** The model servers to read and the timings of each reading: the Config schema and its cross-field rule. */

import type { Volatile } from '@deepseek-ai/cordis'
import Schema from '@deepseek-ai/schemastery'
import { CREDENTIAL_REF, LIMITS, PROGRESS_URL, PROVIDER, type ProgressLimit } from './settings-rules.ts'

/** One model server that answers `GET /progress`. */
export interface ProgressServerConfig {
  /** Provider id, as configured for the model provider plugin, whose compaction requests this server serves. */
  readonly provider: string
  /** HTTP(S) URL of the server's `GET /progress`, such as `http://127.0.0.1:8080/progress`. */
  readonly progressUrl: string
  /** Credential reference holding the server's API key, sent as `Authorization: Bearer <key>`; omit when the server has none. */
  readonly apiKeyEnv?: string
}

/** Which servers to read and how often; every field can be edited in Settings and applies without a restart. */
export interface Config {
  /** Servers to read, at most one per provider; an empty list reads none. @default [] */
  readonly servers: Volatile<readonly ProgressServerConfig[]>
  /** Time between readings of a server while a summary request runs, and before the first. @default 5000 */
  readonly pollIntervalMs: Volatile<number>
  /** Budget for one reading, the answer's body included. @default 5000 */
  readonly requestTimeoutMs: Volatile<number>
}

function limit(name: ProgressLimit) {
  const rule = LIMITS[name]
  return Schema.natural().min(rule.min).max(rule.max).default(rule.default).volatile()
}

const schema = Schema.object({
  servers: Schema.array(Schema.object({
    provider: Schema.string().pattern(PROVIDER).required(),
    progressUrl: Schema.string().pattern(PROGRESS_URL).required(),
    apiKeyEnv: Schema.string().role('credential-ref').pattern(CREDENTIAL_REF),
  })).default([]).volatile(),
  pollIntervalMs: limit('pollIntervalMs'),
  requestTimeoutMs: limit('requestTimeoutMs'),
})

/**
 * Find a provider that two servers name.
 * @param servers - the validated servers.
 * @returns the issue at the second server, or `undefined` when each provider appears once.
 */
function repeatedProvider(servers: readonly ProgressServerConfig[]): { message: string; path: PropertyKey[] } | undefined {
  for (const [index, server] of servers.entries()) {
    if (servers.findIndex(other => other.provider === server.provider) !== index) {
      return { message: `servers lists the provider ${JSON.stringify(server.provider)} more than once`, path: ['servers', index, 'provider'] }
    }
  }
  return undefined
}

// Schemastery has no rule across list items, so this rule wraps the Standard Schema validation that Cordis runs for
// Loader activation, volatile updates, and the configuration editor's check before it persists a Settings write. The
// property is not enumerable, so serialized form schemas omit it.
/* jscpd:ignore-start -- every config with a cross-field rule wraps validation this way; Schemastery offers no refinement to share. */
const standard = schema['~standard']
Object.defineProperty(schema, '~standard', {
  value: {
    ...standard,
    validate(value: unknown): ReturnType<typeof standard.validate> {
      const result = standard.validate(value)
      if (result instanceof Promise || result.issues !== undefined) return result
      const issue = repeatedProvider((result.value as Config).servers.get())
      return issue === undefined ? result : { issues: [issue] }
    },
  },
})
/* jscpd:ignore-end */

/**
 * Validate the servers and timings. Validation through the Standard Schema interface, which Cordis uses, also refuses
 * two servers for the same provider; calling the schema directly checks the fields alone.
 */
export const Config = schema
