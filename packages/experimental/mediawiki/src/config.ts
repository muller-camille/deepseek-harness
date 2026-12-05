/** The wikis the tools read and the limits every call shares: the Config schema and its cross-field rules. */

import type { Volatile } from '@deepseek-ai/cordis'
import Schema from '@deepseek-ai/schemastery'
import { apiUrlProblem, LIMITS, WIKI_ID, type WikiLimit } from './settings-rules.ts'

/** One wiki the tools can read. */
export interface WikiConfig {
  /** Name the model passes as `wiki`: a letter, then letters, digits, `_`, or `-`; unique within `wikis`. */
  readonly id: string
  /** What the wiki holds, shown to the model beside its id. */
  readonly description?: string
  /** Absolute http(s) URL of the wiki's `api.php`, such as `http://wiki.intranet/w/api.php`. */
  readonly apiUrl: string
}

/** The wikis and the limits for each tool call; every field can be edited in Settings and applies without a restart. */
export interface Config {
  /** Wikis the tools can read; an empty list registers no tools. @default [] */
  readonly wikis: Volatile<readonly WikiConfig[]>
  /** Budget for one HTTP request to a wiki, including reading its answer. @default 15000 */
  readonly timeoutMs: Volatile<number>
  /** Cap on the complete text one `wiki_read` returns. @default 40000 */
  readonly maxContentChars: Volatile<number>
  /** Default and maximum number of results one `wiki_search` returns. @default 10 */
  readonly searchLimit: Volatile<number>
}

function limit(name: WikiLimit) {
  const rule = LIMITS[name]
  return Schema.natural().min(rule.min).max(rule.max).default(rule.default).volatile()
}

const schema = Schema.object({
  wikis: Schema.array(Schema.object({
    id: Schema.string().pattern(WIKI_ID).required(),
    description: Schema.string(),
    apiUrl: Schema.string().required(),
  })).default([]).volatile(),
  timeoutMs: limit('timeoutMs'),
  maxContentChars: limit('maxContentChars'),
  searchLimit: limit('searchLimit'),
})

type Issue = { message: string; path: PropertyKey[] }

/**
 * Find the first rule the fields alone cannot express.
 * @param input - the raw config, which the field validation accepted.
 * @param wikis - the validated wikis.
 * @returns the issue, or `undefined` when the config is usable.
 */
function crossFieldIssue(input: unknown, wikis: readonly WikiConfig[]): Issue | undefined {
  // An absent config, as the bundle patch inserts the row, validates to the defaults.
  if (typeof input === 'object' && input !== null && Object.hasOwn(input, 'apiUrl')) {
    return { message: 'apiUrl belongs to an entry of wikis; list each wiki there with an id', path: ['apiUrl'] }
  }
  for (const [index, wiki] of wikis.entries()) {
    const problem = apiUrlProblem(wiki.apiUrl)
    if (problem !== undefined) return { message: problem, path: ['wikis', index, 'apiUrl'] }
    if (wikis.findIndex(other => other.id === wiki.id) !== index) {
      return { message: `wikis lists the id ${JSON.stringify(wiki.id)} more than once`, path: ['wikis', index, 'id'] }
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
      const issue = crossFieldIssue(value, (result.value as Config).wikis.get())
      return issue === undefined ? result : { issues: [issue] }
    },
  },
})
/* jscpd:ignore-end */

/**
 * Validate the wikis and limits. Validation through the Standard Schema interface, which Cordis uses, also refuses an
 * unusable `api.php` address, two wikis with the same id, and an `apiUrl` at the top level; calling the schema directly
 * checks the fields alone.
 */
export const Config = schema
