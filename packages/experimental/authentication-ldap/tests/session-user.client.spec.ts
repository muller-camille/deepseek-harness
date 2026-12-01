import { afterEach, describe, expect, it, vi } from 'vitest'
import { SessionUser } from '../src/client/session-user.ts'

afterEach(() => { vi.restoreAllMocks() })

describe('SessionUser', () => {
  it('reads the signed-in username once', async () => {
    const fetcher = vi.fn(async (_input: string | URL, _init?: RequestInit) => new Response(JSON.stringify({ username: 'alice' })))
    const user = new SessionUser(fetcher)
    await user.load()
    expect(fetcher.mock.calls[0]?.[0]).toBe('api/ldap.session')
    expect(user.store.getSnapshot()).toBe('alice')
  })

  it('stays null for another sign-in, a refusal, a failure, or after disposal', async () => {
    vi.spyOn(console, 'debug').mockImplementation(() => {})
    for (const fetcher of [
      async () => new Response(JSON.stringify({ username: null })),
      async () => new Response('', { status: 401 }),
      async () => { throw new Error('offline') },
    ]) {
      const user = new SessionUser(fetcher)
      await user.load()
      expect(user.store.getSnapshot()).toBeNull()
    }
    const late = Promise.withResolvers<Response>()
    const user = new SessionUser(() => late.promise)
    const loading = user.load()
    user.dispose()
    late.resolve(new Response(JSON.stringify({ username: 'alice' })))
    await loading
    expect(user.store.getSnapshot()).toBeNull()
    const aborted = new SessionUser((_input, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => { reject(new DOMException('aborted', 'AbortError')) })
    }))
    const pending = aborted.load()
    aborted.dispose()
    await pending
    expect(console.debug).toHaveBeenCalledTimes(1)
  })

  it('uses the global fetch by default', async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ username: 'bob' })))
    vi.stubGlobal('fetch', fetcher)
    const user = new SessionUser()
    await user.load()
    expect(user.store.getSnapshot()).toBe('bob')
    vi.unstubAllGlobals()
  })
})
