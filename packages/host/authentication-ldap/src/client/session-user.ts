/** The signed-in directory user of this browser, read once from the Host. */

import { createSnapshotStore, type SnapshotStore } from '@deepseek-ai/dsh-client-store'
import { SESSION_ROUTE } from '../routes.ts'
import type { LdapSessionInfo } from '../types.ts'

/** HTTP carrier for the session route. */
type Fetch = (input: string | URL, init: RequestInit) => Promise<Response>

/** Page global of the carrier a shell installs when the Host runs in another execution context, such as the Web preview's worker. */
interface PageTransportGlobal {
  __DSH_TRANSPORT__?: { fetch?: Fetch }
}

/** Send through the shell's carrier when the page has one, and through the browser's fetch otherwise. */
const pageFetch: Fetch = (input, init) => {
  const carrier = (globalThis as PageTransportGlobal).__DSH_TRANSPORT__?.fetch
  return carrier === undefined ? fetch(input, init) : carrier(new URL(input, document.baseURI), init)
}

/** Reads the username behind this browser's session; null while unknown or when signed in another way. */
export class SessionUser {
  /** The username, or null. */
  readonly store: SnapshotStore<string | null> = createSnapshotStore<string | null>(null)
  private readonly abort = new AbortController()

  /** @param fetcher - HTTP carrier; the default sends through the shell's carrier when the page has one. */
  constructor(private readonly fetcher: Fetch = pageFetch) {}

  /**
   * Read the username once.
   * @returns after the read settles; a failed read leaves the store null.
   */
  async load(): Promise<void> {
    try {
      const response = await this.fetcher(SESSION_ROUTE, { signal: this.abort.signal })
      if (!response.ok) return
      const info = await response.json() as LdapSessionInfo
      if (!this.abort.signal.aborted && typeof info.username === 'string') this.store.set(info.username)
    } catch (error: unknown) {
      if (!this.abort.signal.aborted) console.debug('authentication-ldap: session read failed', error)
    }
  }

  /** Stop a pending read. */
  dispose(): void {
    this.abort.abort()
  }
}
