/** Wire types of `GET /api/compaction.progress`, shared by the Host route and the browser plugin. */

/** Why the model server's progress could not be read. */
export type ProgressFailure =
  /** The server answered with an HTTP error status. */
  | { readonly reason: 'http'; readonly status: number }
  /**
   * `timeout`: no answer within `requestTimeoutMs`; `network`: the server could not be reached; `invalid`: the
   * answer was not the expected JSON; `credential`: the configured `apiKeyEnv` holds no usable key.
   */
  | { readonly reason: 'timeout' | 'network' | 'invalid' | 'credential' }

/** Where the compaction summary request is on the model server, as of one reading. */
export type ServerReading =
  /** No slot holds the request yet; `queuedRequests` is the server's whole queue, this request included once it arrived. */
  | { readonly state: 'waiting'; readonly queuedRequests: number }
  /**
   * The server is reading the prompt: `doneTokens` of `totalTokens` are in the slot, the cached ones included.
   * `totalTokens` is 0 until the prompt is tokenized. The rate and the time left are null until the server has
   * measured them.
   */
  | {
    readonly state: 'reading'
    readonly doneTokens: number
    readonly totalTokens: number
    readonly tokensPerSecond: number | null
    readonly etaMs: number | null
  }
  /** The server is writing the summary: `tokens` written so far; the rate is null until measured. */
  | { readonly state: 'writing'; readonly tokens: number; readonly tokensPerSecond: number | null }
  /** The server answered HTTP 503: it is loading its model and serves no request yet. */
  | { readonly state: 'loading' }
  /** The latest reading failed. */
  | { readonly state: 'unavailable'; readonly failure: ProgressFailure }

/** The latest reading of one Session's running summary request. */
export interface CompactionProgress {
  /** Host time the summary request was sent. */
  readonly sentAt: number
  /** Host time the reading was taken. */
  readonly readAt: number
  /** What the reading found. */
  readonly reading: ServerReading
}

/** Body of `GET /api/compaction.progress?session=<id>`. */
export interface CompactionProgressResponse {
  /** How often the Host reads the model server; a browser reading the route more often gets the same reading. */
  readonly pollIntervalMs: number
  /** The latest reading, or null while no summary request of the Session runs or before its first reading. */
  readonly progress: CompactionProgress | null
}
