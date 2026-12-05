/**
 * Whether the Host holds a credential under each reference a settings page
 * names, and the write that stores one. A credential value travels to the
 * Host only: reads report whether a reference is configured, never its value.
 */

/** Batch bound of one `describe` call, the Host's own limit for one request. */
const DESCRIBE_BATCH = 64

/**
 * The credentials Remote calls this state reads and writes through. A page
 * passes its `ctx.remote.credentials` namespace, so the primitive carries no
 * transport of its own.
 */
export interface SettingsCredentialRemote {
  /**
   * Describe several references.
   * @param refs - reference names, at most 64.
   * @returns per reference whether a credential is configured, or a refusal.
   */
  describe(refs: string[]): Promise<
    | { readonly ok: true; readonly value: Readonly<Record<string, { readonly configured: boolean }>> }
    | { readonly ok: false }
  >
  /**
   * Store one value.
   * @param ref - reference name to store under.
   * @param value - the non-empty value.
   * @returns whether the Host accepted the write.
   */
  set(ref: string, value: string): Promise<{ readonly ok: boolean }>
}

/**
 * The configured state of the references one page shows. A reference is read
 * once when first observed and again after a write or a refresh; only the
 * latest read of a reference publishes its answer.
 */
export class SettingsCredentials {
  private readonly known = new Map<string, boolean>()
  /** Sequence of the latest read per reference that has not answered yet. */
  private readonly reading = new Map<string, number>()
  private readonly listeners = new Set<() => void>()
  private sequence = 0
  private disposed = false

  /** @param remote - the page's credentials Remote namespace. */
  constructor(private readonly remote: SettingsCredentialRemote) {}

  /**
   * Whether the Host reports a credential under `ref`.
   * @param ref - reference name.
   * @returns the last answer, or undefined before the reference was read.
   */
  configured(ref: string): boolean | undefined {
    return this.known.get(ref)
  }

  /**
   * Observe answers that change a reference's state.
   * @param listener - invoked after a read changes any known state.
   * @returns the disposer removing this listener.
   */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  /**
   * Read each reference that has neither an answer nor a running read.
   * @param refs - references the page shows.
   */
  observe(refs: Iterable<string>): void {
    const unread = [...new Set(refs)].filter(ref => !this.known.has(ref) && !this.reading.has(ref))
    if (unread.length > 0) void this.read(unread)
  }

  /**
   * Read a reference again after another surface reported a change to it; a
   * reference this page never observed is left alone.
   * @param ref - the changed reference.
   */
  refresh(ref: string): void {
    if (this.known.has(ref) || this.reading.has(ref)) void this.read([ref])
  }

  /**
   * Store a value, then read the reference again.
   * @param ref - reference name to store under.
   * @param value - the non-empty value.
   * @returns whether the Host reports the reference configured afterwards.
   */
  async write(ref: string, value: string): Promise<boolean> {
    const stored = await this.remote.set(ref, value)
    if (!stored.ok) return false
    return (await this.read([ref]))?.get(ref) === true
  }

  /** Stop publishing; answers that arrive later are dropped. */
  dispose(): void {
    this.disposed = true
    this.listeners.clear()
  }

  /**
   * Describe `refs` in Host-sized batches and publish the answers of reads that are still the latest.
   * @returns every answer this read received, or undefined after disposal.
   */
  private async read(refs: readonly string[]): Promise<ReadonlyMap<string, boolean> | undefined> {
    const sequence = ++this.sequence
    for (const ref of refs) this.reading.set(ref, sequence)
    const answers = new Map<string, boolean>()
    let changed = false
    for (let start = 0; start < refs.length; start += DESCRIBE_BATCH) {
      const batch = refs.slice(start, start + DESCRIBE_BATCH)
      const response = await this.remote.describe(batch)
      if (this.disposed) return undefined
      for (const ref of batch) {
        const configured = response.ok ? response.value[ref]?.configured : undefined
        if (configured !== undefined) answers.set(ref, configured)
        if (this.reading.get(ref) !== sequence) continue
        this.reading.delete(ref)
        if (configured === undefined || this.known.get(ref) === configured) continue
        this.known.set(ref, configured)
        changed = true
      }
    }
    if (changed) for (const listener of this.listeners) listener()
    return answers
  }
}
