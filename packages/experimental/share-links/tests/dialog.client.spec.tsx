// @vitest-environment jsdom
import { bindSnapshotSelector, contextMenuHook, makeTranslate, responsiveHooks, themeHooks } from '@deepseek-ai/dsh-client-test-runtime'
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { GlobalStandardProps } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { ShareLinksController } from '../src/client/controller.ts'
import { ShareDialog, type ShareDialogProps } from '../src/client/ShareDialog.tsx'
import { en } from '../src/client/locales.ts'
import type { ShareId, ShareView } from '../src/types.ts'

const SID = brandString<SessionId>('session-dialog')
const unused = (): never => { throw new Error('the share dialog consumes no Session hooks') }
const standard: GlobalStandardProps = {
  useSessions: unused, useSessionStatus: unused, useSessionRetainInfo: unused,
  useSessionAccess: () => true, useRemoteAccess: () => true, useWorkspaceAccess: () => true,
  usePanelInfo: unused, useContextMenu: contextMenuHook(), ...responsiveHooks(), ...themeHooks(),
  useResource: unused, useWorkspaces: unused,
}
const view = (id: string, target: ShareView['target']): ShareView => ({
  id: brandString<ShareId>(id), target, sessionId: SID, label: target === 'session' ? '' : id, createdAt: '2026-11-30T10:00:00.000Z',
  route: `share/${id}/`, ...target === 'session' ? {} : { path: `/work/${id}` },
})
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status })

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function bench(fetcher: (input: string | URL) => Promise<Response>, clipboard = vi.fn(async () => true)) {
  const controller = new ShareLinksController(fetcher, () => 'http://198.51.100.4:3080/', clipboard)
  const actions = {
    close: vi.fn(() => { controller.close() }),
    copy: vi.fn((share: ShareView) => { void controller.copy(share) }),
    stop: vi.fn((share: ShareView) => { void controller.stop(share) }),
    showList: vi.fn(() => { void controller.showList() }),
    linkOf: (share: ShareView) => controller.linkOf(share),
  }
  const props: ShareDialogProps = { ...standard, useShareDialog: bindSnapshotSelector(controller.store), ...actions, t: makeTranslate(en) }
  const rendered = render(<ShareDialog {...props} />)
  return { controller, actions, rendered }
}

describe('ShareDialog', () => {
  it('renders nothing while closed', () => {
    const b = bench(async () => json({}))
    expect(b.rendered.container.innerHTML).toBe('')
  })

  it('shows a conversation link with copy, open, stop, and the full list', async () => {
    const link = view('conv', 'session')
    const pending = Promise.withResolvers<Response>()
    const fetcher = vi.fn((input: string | URL) => String(input) === 'api/share.create' ? pending.promise : Promise.resolve(json({ revoked: true })))
    const b = bench(fetcher)
    let sharing!: Promise<void>
    act(() => { sharing = b.controller.share({ target: 'session', sessionId: SID }) })
    expect(b.rendered.getByRole('dialog', { name: 'Share read-only link' }).textContent).toContain('Creating link...')
    await act(async () => { pending.resolve(json(link)); await sharing })
    const dialog = b.rendered.getByRole('dialog', { name: 'Share read-only link' })
    expect(dialog.textContent).toContain('can read this conversation')
    const input = b.rendered.getByRole('textbox', { name: 'Read-only link' })
    expect((input as HTMLInputElement).value).toBe('http://198.51.100.4:3080/share/conv/')
    fireEvent.focus(input)
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    fireEvent.click(b.rendered.getByRole('button', { name: 'Open' }))
    expect(open).toHaveBeenCalledWith('http://198.51.100.4:3080/share/conv/', '_blank', 'noopener,noreferrer')
    await act(async () => { fireEvent.click(b.rendered.getByRole('button', { name: 'Copy link' })) })
    expect(b.rendered.getByRole('button', { name: 'Copied' })).toBeTruthy()
    await act(async () => { fireEvent.click(b.rendered.getByRole('button', { name: 'Stop sharing' })) })
    expect(b.rendered.getByRole('dialog').textContent).toContain('This link no longer works.')
    fireEvent.click(b.rendered.getByRole('button', { name: 'All shared links' }))
    expect(b.actions.showList).toHaveBeenCalledOnce()
    fireEvent.click(b.rendered.getByRole('button', { name: 'Done' }))
    expect(b.rendered.queryByRole('dialog')).toBeNull()
  })

  it('describes file and folder links and shows create failures', async () => {
    const fetcher = vi.fn<(input: string | URL) => Promise<Response>>()
    const b = bench(fetcher)
    for (const [target, text] of [['file', 'can open this file'], ['folder', 'Hidden files and folders are not shared.']] as const) {
      fetcher.mockResolvedValueOnce(json(view(target, target)))
      await act(() => b.controller.share({ target: 'path', sessionId: SID, path: target }))
      expect(b.rendered.getByRole('dialog').textContent).toContain(text)
      expect(b.rendered.getByRole('dialog').textContent).toContain(`/work/${target}`)
    }
    fetcher.mockResolvedValueOnce(json({}, 500))
    await act(() => b.controller.share({ target: 'path', sessionId: SID, path: 'x' }))
    expect(b.rendered.getByRole('dialog').textContent).toContain('Could not create the link. Try again.')
    expect(b.rendered.queryByRole('button', { name: 'Stop sharing' })).toBeNull()
  })

  it('lists links, copies and stops one, and shows list states and failures', async () => {
    const one = view('one', 'session'), two = view('two', 'folder')
    const list = Promise.withResolvers<Response>()
    const fetcher = vi.fn((input: string | URL) => String(input) === 'api/share.list' ? list.promise : Promise.resolve(json({}, 500)))
    const clipboard = vi.fn(async () => true)
    const b = bench(fetcher, clipboard)
    let listing!: Promise<void>
    act(() => { listing = b.controller.showList() })
    expect(b.rendered.getByRole('dialog', { name: 'Shared links' }).textContent).toContain('Loading shared links...')
    await act(async () => { list.resolve(json({ shares: [one, two] })); await listing })
    const text = b.rendered.getByRole('dialog').textContent
    expect(text).toContain('Conversation · http://198.51.100.4:3080/share/one/')
    expect(text).toContain('Folder · /work/two')
    await act(async () => { fireEvent.click(b.rendered.getAllByRole('button', { name: 'Copy link' })[1]!) })
    expect(clipboard).toHaveBeenCalledWith('http://198.51.100.4:3080/share/two/')
    expect(b.rendered.getAllByRole('button', { name: /Copy link|Copied/u }).map(button => button.textContent)).toEqual(['Copy link', 'Copied'])
    await act(async () => { fireEvent.click(b.rendered.getAllByRole('button', { name: 'Stop sharing' })[0]!) })
    expect(b.rendered.getByRole('alert').textContent).toBe('Could not stop sharing. Try again.')
    clipboard.mockResolvedValueOnce(false)
    await act(async () => { fireEvent.click(b.rendered.getAllByRole('button', { name: /Copy link|Copied/u })[0]!) })
    expect(b.rendered.getByRole('alert').textContent).toBe('Could not write to the clipboard.')

    fetcher.mockImplementation(async (input: string | URL) => String(input) === 'api/share.list' ? json({ shares: [] }) : json({ revoked: true }))
    await act(() => b.controller.showList())
    expect(b.rendered.getByRole('dialog').textContent).toContain('Nothing is shared.')
    fetcher.mockImplementation(async () => json({}, 500))
    await act(() => b.controller.showList())
    expect(b.rendered.getByRole('dialog').textContent).toContain('Could not load the shared links. Try again.')
    fireEvent.click(b.rendered.getByRole('button', { name: 'Done' }))
    expect(b.actions.close).toHaveBeenCalled()
  })
})
