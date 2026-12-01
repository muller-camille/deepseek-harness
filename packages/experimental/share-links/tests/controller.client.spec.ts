import { afterEach, describe, expect, it, vi } from 'vitest'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { ShareLinksController } from '../src/client/controller.ts'
import type { ShareId, ShareView } from '../src/types.ts'

const SID = brandString<SessionId>('session-client')
const view = (id: string, target: ShareView['target'] = 'session'): ShareView => ({
  id: brandString<ShareId>(id), target, sessionId: SID, label: id, createdAt: '2026-11-30T10:00:00.000Z', route: `share/${id}/`,
  ...target === 'session' ? {} : { path: `/work/${id}` },
})
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status })

afterEach(() => { vi.restoreAllMocks() })

function controller(fetcher: (input: string | URL, init?: RequestInit) => Promise<Response>, clipboard = vi.fn(async () => true)) {
  return new ShareLinksController(fetcher, () => 'http://192.0.2.7:3080/app/', clipboard)
}

describe('ShareLinksController', () => {
  it('creates a link, copies it, and stops sharing', async () => {
    const link = view('one')
    const fetcher = vi.fn(async (input: string | URL) => String(input) === 'api/share.create' ? json(link) : json({ revoked: true }))
    const clipboard = vi.fn(async () => true)
    const c = controller(fetcher, clipboard)
    const pending = c.share({ target: 'session', sessionId: SID })
    expect(c.store.getSnapshot().view).toMatchObject({ kind: 'link', link: { status: 'creating' } })
    await pending
    expect(fetcher).toHaveBeenCalledWith('api/share.create', expect.objectContaining({ method: 'POST', body: JSON.stringify({ target: 'session', sessionId: SID }) }))
    expect(c.store.getSnapshot().view).toEqual({ kind: 'link', link: { status: 'ready', share: link } })
    expect(c.linkOf(link)).toBe('http://192.0.2.7:3080/app/share/one/')
    await c.copy(link)
    expect(clipboard).toHaveBeenCalledWith('http://192.0.2.7:3080/app/share/one/')
    expect(c.store.getSnapshot()).toMatchObject({ copied: 'one', failure: null })
    await c.stop(link)
    expect(fetcher).toHaveBeenLastCalledWith('api/share.revoke', expect.objectContaining({ body: JSON.stringify({ id: 'one' }) }))
    expect(c.store.getSnapshot().view).toEqual({ kind: 'link', link: { status: 'revoked', share: link } })
    c.close()
    expect(c.store.getSnapshot().view).toBeNull()
    await c.dispose()
  })

  it('reports create, list, copy, and stop failures', async () => {
    const fetcher = vi.fn(async (input: string | URL) => {
      if (String(input) === 'api/share.list') throw new Error('offline')
      return json({ error: 'no' }, 500)
    })
    const clipboard = vi.fn(async () => false)
    const c = controller(fetcher, clipboard)
    vi.spyOn(console, 'debug').mockImplementation(() => {})
    await c.share({ target: 'path', sessionId: SID, path: 'site' })
    expect(c.store.getSnapshot().view).toEqual({ kind: 'link', link: { status: 'failed', request: { target: 'path', sessionId: SID, path: 'site' } } })
    await c.showList()
    expect(c.store.getSnapshot().view).toEqual({ kind: 'list', list: { status: 'failed' } })
    await c.copy(view('x'))
    expect(c.store.getSnapshot()).toMatchObject({ copied: null, failure: 'copy' })
    clipboard.mockRejectedValueOnce(new Error('denied'))
    await c.copy(view('x'))
    expect(c.store.getSnapshot().failure).toBe('copy')
    await c.stop(view('x'))
    expect(c.store.getSnapshot().failure).toBe('stop')
    fetcher.mockRejectedValueOnce(new Error('offline'))
    await c.stop(view('x'))
    expect(c.store.getSnapshot().failure).toBe('stop')
    fetcher.mockRejectedValueOnce(new Error('offline'))
    await c.share({ target: 'session', sessionId: SID })
    expect(c.store.getSnapshot().view).toMatchObject({ kind: 'link', link: { status: 'failed' } })
    fetcher.mockResolvedValueOnce(json({}, 500))
    await c.showList()
    expect(c.store.getSnapshot().view).toEqual({ kind: 'list', list: { status: 'failed' } })
    fetcher.mockResolvedValueOnce(json({ revoked: true }))
    await c.stop(view('x'))
    expect(c.store.getSnapshot()).toMatchObject({ view: { kind: 'list', list: { status: 'failed' } }, failure: null })
    await c.dispose()
  })

  it('lists links and removes a stopped one without touching another dialog link', async () => {
    const one = view('one'), two = view('two', 'folder')
    const fetcher = vi.fn(async (input: string | URL) => String(input) === 'api/share.list' ? json({ shares: [one, two] }) : json({ revoked: true }))
    const c = controller(fetcher)
    const pending = c.showList()
    expect(c.store.getSnapshot().view).toEqual({ kind: 'list', list: { status: 'loading' } })
    await pending
    expect(c.store.getSnapshot().view).toEqual({ kind: 'list', list: { status: 'ready', shares: [one, two] } })
    await c.stop(two)
    expect(c.store.getSnapshot().view).toEqual({ kind: 'list', list: { status: 'ready', shares: [one] } })
    fetcher.mockResolvedValueOnce(json(one))
    await c.share({ target: 'session', sessionId: SID })
    await c.stop(two)
    expect(c.store.getSnapshot().view).toEqual({ kind: 'link', link: { status: 'ready', share: one } })
    fetcher.mockResolvedValueOnce(json({}, 500))
    await c.share({ target: 'session', sessionId: SID })
    await c.stop(one)
    expect(c.store.getSnapshot().view).toMatchObject({ kind: 'link', link: { status: 'failed' } })
    const closing = c.stop(one)
    c.close()
    await closing
    expect(c.store.getSnapshot().view).toBeNull()
    await c.dispose()
  })

  it('keeps only the latest share or list request and ignores work after disposal', async () => {
    const first = Promise.withResolvers<Response>(), list = Promise.withResolvers<Response>()
    const fetcher = vi.fn((input: string | URL, init?: RequestInit) => {
      if (String(input) === 'api/share.list') return list.promise
      return fetcher.mock.calls.length === 1
        ? first.promise.then((response) => { init?.signal?.throwIfAborted(); return response })
        : Promise.resolve(json(view('second')))
    })
    const c = controller(fetcher)
    const older = c.share({ target: 'session', sessionId: SID })
    await c.share({ target: 'session', sessionId: SID })
    first.resolve(json(view('first')))
    await older
    expect(c.store.getSnapshot().view).toEqual({ kind: 'link', link: { status: 'ready', share: view('second') } })
    const listing = c.showList()
    c.close()
    list.resolve(json({ shares: [] }))
    await listing
    expect(c.store.getSnapshot().view).toBeNull()
    fetcher.mockImplementationOnce((_input: string | URL, init?: RequestInit) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => { reject(new DOMException('aborted', 'AbortError')) })
    }))
    const aborted = c.showList()
    c.close()
    await aborted
    expect(c.store.getSnapshot().view).toBeNull()

    const late = Promise.withResolvers<Response>()
    fetcher.mockImplementation(() => late.promise)
    const lateFetch = vi.fn(async () => true)
    const d = controller(fetcher, lateFetch)
    const stopping = d.stop(view('z'))
    const copying = d.copy(view('z'))
    const disposing = d.dispose()
    late.resolve(json({ revoked: true }))
    await Promise.all([stopping, copying, disposing])
    expect(d.store.getSnapshot()).toMatchObject({ view: null, failure: null, copied: null })
    await d.share({ target: 'session', sessionId: SID })
    await d.showList()
    expect(d.store.getSnapshot().view).toBeNull()
    await c.dispose()
  })

  it('reads the document base URL, fetch, and clipboard by default', async () => {
    const fetcher = vi.fn(async () => json({ shares: [] }))
    vi.stubGlobal('fetch', fetcher)
    vi.stubGlobal('document', { baseURI: 'http://127.0.0.1:3080/' })
    const c = new ShareLinksController()
    await c.showList()
    expect(fetcher).toHaveBeenCalledWith('api/share.list', expect.anything())
    expect(c.linkOf(view('d'))).toBe('http://127.0.0.1:3080/share/d/')
    vi.unstubAllGlobals()
    await c.dispose()
  })
})
