// @vitest-environment jsdom
/** The compaction progress row page: its registration and unload, the credential refresh, and the summary and page views. */

import { Context } from '@deepseek-ai/cordis'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { bindSnapshotSelector, makeTranslate, stubConfigForm, TestRemote } from '@deepseek-ai/dsh-client-test-runtime'
import { SettingsListPageForm, type SettingsCredentialRemote, type SettingsListPageInjected } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { SlotRegistry } from '@deepseek-ai/dsh-client-ui-renderer/client'
import { apply, inject } from '../src/client/index.ts'
import { en, NS, zh } from '../src/client/locales.ts'
import { ProgressSettings, type ProgressSettingsProps } from '../src/client/ProgressSettings.tsx'
import { PROGRESS_SETTINGS } from '../src/client/settings.ts'

afterEach(cleanup)

interface ProgressSection {
  servers: { provider: string; progressUrl: string; apiKeyEnv?: string }[]
  pollIntervalMs: number
  requestTimeoutMs: number
}

const LOCAL = { provider: 'local', progressUrl: 'http://127.0.0.1:8080/progress', apiKeyEnv: 'LOCAL_MODEL_API_KEY' }
const SECTION: ProgressSection = { servers: [LOCAL], pollIntervalMs: 5_000, requestTimeoutMs: 5_000 }
const KEY = '@deepseek-ai/dsh-compaction-progress#compaction-progress'

function credentials() {
  const describe = vi.fn<SettingsCredentialRemote['describe']>(refs => Promise.resolve({
    ok: true, value: Object.fromEntries(refs.map(ref => [ref, { configured: ref === 'LOCAL_MODEL_API_KEY' }])),
  }))
  const set = vi.fn<SettingsCredentialRemote['set']>(() => Promise.resolve({ ok: true }))
  return { describe, set }
}

async function bench(withCredentials = true) {
  const ctx = new Context()
  const form = stubConfigForm<ProgressSection>()
  ctx.provide('configForms', {
    get: (name: string) => {
      if (name !== 'compaction-progress') throw new Error(`no form expected for the entry ${name}`)
      return form.scope
    },
  } as never)
  const store = credentials()
  const remote = new TestRemote(ctx, withCredentials ? { credentials: store } : {})
  await ctx.plugin(SlotRegistry)
  ctx.slots.register({
    name: 'root',
    children: {
      'plugins.row.config': { kind: 'keyed', scope: 'root' },
      'conversation.chat.compaction.progress': { kind: 'list', scope: 'session', inline: true },
    },
  } as never, () => null)
  ctx.provide('locale', new LocaleRuntime(ctx))
  ctx.locale.setLocale('en')
  const fiber = ctx.plugin({ inject: [...inject], apply })
  await fiber.await()
  const entry = () => ctx.slots.entries('plugins.row.config').find(candidate => candidate.options.key === KEY)
  return { ctx, form, store, remote, fiber, entry }
}

describe('compaction-progress row page', () => {
  it('registers over the compaction-progress entry, refreshes an API key stored elsewhere, and unregisters on unload', async () => {
    const b = await bench()
    expect(b.entry()?.component).toBe(ProgressSettings)
    const hooks = (b.entry()?.inject?.() as Partial<SettingsListPageInjected> | undefined)?.hooks
    if (hooks === undefined) throw new Error('expected the row page face')
    b.form.publish({ status: 'ready', value: SECTION, base: SECTION, user: {}, writable: true, revision: 1 })
    await vi.waitFor(() => { expect(hooks.listPage.getSnapshot().list.rows[0]?.cells.apiKey?.configured).toBe(true) })
    expect(b.store.describe).toHaveBeenCalledTimes(1)
    b.remote.emit('credentials/reference-updated', ['LOCAL_MODEL_API_KEY'])
    await vi.waitFor(() => { expect(b.store.describe).toHaveBeenCalledTimes(2) })

    await b.fiber.dispose()
    expect(b.entry()).toBeUndefined()
    expect(b.form.listenerCount()).toBe(0)
    b.remote.emit('credentials/reference-updated', ['LOCAL_MODEL_API_KEY'])
    expect(b.store.describe).toHaveBeenCalledTimes(2)
    await b.ctx.fiber.dispose()
  })

  it('waits for the credentials Remote while the progress text needs only slots and locale', async () => {
    const b = await bench(false)
    expect(inject).toEqual(['slots', 'locale'])
    expect(b.entry()).toBeUndefined()
    expect(b.ctx.slots.entries('conversation.chat.compaction.progress')).toHaveLength(1)
    b.remote.provideNamespaces({ credentials: credentials() })
    await vi.waitFor(() => { expect(b.entry()?.component).toBe(ProgressSettings) })
    expect(b.ctx.locale.bind(NS)('summary.other', { count: 3 })).toBe('3 servers')
    b.ctx.locale.setLocale('zh')
    expect(b.ctx.locale.bind(NS)('summary.other', { count: 3 })).toBe(zh['summary.other'].replace('{count}', '3'))
    await b.ctx.fiber.dispose()
  })
})

function mount(view: 'page' | 'summary', section?: ProgressSection) {
  const form = stubConfigForm<ProgressSection>()
  if (section !== undefined) form.publish({ status: 'ready', value: section, base: section, user: {}, writable: true, revision: 3 })
  const store = credentials()
  const page = new SettingsListPageForm(form.scope, PROGRESS_SETTINGS, store)
  const { hooks, ...actions } = page.inject()
  const props = { view, ...actions, useListPage: bindSnapshotSelector(hooks.listPage), t: makeTranslate(en) } as ProgressSettingsProps
  return { form, store, page, rendered: render(<ProgressSettings {...props} />) }
}

describe('ProgressSettings', () => {
  it('counts the servers in the summary view, and shows nothing while the Host does not serve the row', () => {
    const cases: [ProgressSection | undefined, string][] = [
      [undefined, ''],
      [{ ...SECTION, servers: [] }, 'No servers'],
      [SECTION, '1 server'],
      [{ ...SECTION, servers: [LOCAL, { ...LOCAL, provider: 'remote' }] }, '2 servers'],
    ]
    for (const [section, text] of cases) {
      const m = mount('summary', section)
      expect(m.rendered.container.textContent).toBe(text)
      m.rendered.unmount()
      m.page.dispose()
    }
  })

  it('adds a server with its API key and a timing change through one save', async () => {
    const m = mount('page', SECTION)
    expect(screen.getByText(en['settings.servers.hint'])).toBeTruthy()
    expect(screen.getByLabelText(en['settings.pollIntervalMs']).getAttribute('inputmode')).toBe('numeric')
    expect(await within(screen.getByRole('group', { name: 'local' })).findByText(en['settings.apiKey.stored'])).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: en['settings.add'] }))
    const added = screen.getByRole('group', { name: 'Server 2' })
    expect(within(added).getByLabelText(en['settings.progressUrl']).getAttribute('placeholder')).toBe('http://127.0.0.1:8080/progress')
    fireEvent.change(within(added).getByLabelText(en['settings.provider']), { target: { value: 'remote' } })
    const remote = screen.getByRole('group', { name: 'remote' })
    fireEvent.change(within(remote).getByLabelText(en['settings.progressUrl']), { target: { value: 'http://gpu.intranet:8080/progress' } })
    fireEvent.change(within(remote).getByLabelText(en['settings.apiKeyEnv']), { target: { value: 'REMOTE_API_KEY' } })
    fireEvent.change(within(remote).getByLabelText(en['settings.apiKey']), { target: { value: 'key' } })
    fireEvent.change(screen.getByLabelText(en['settings.requestTimeoutMs']), { target: { value: '2000' } })
    fireEvent.click(screen.getByRole('button', { name: en['settings.save'] }))
    await vi.waitFor(() => { expect(m.store.set).toHaveBeenCalledWith('REMOTE_API_KEY', 'key') })
    expect(m.form.mutate).toHaveBeenCalledWith([
      { op: 'set', path: ['servers'], value: [LOCAL, { provider: 'remote', progressUrl: 'http://gpu.intranet:8080/progress', apiKeyEnv: 'REMOTE_API_KEY' }] },
      { op: 'set', path: ['requestTimeoutMs'], value: 2_000 },
    ], 3)
    m.rendered.unmount()
    m.page.dispose()
    expect(m.form.listenerCount()).toBe(0)
  })

  it('refuses a repeated provider, an address that is not http(s), and an API key without a reference', () => {
    const m = mount('page', SECTION)
    fireEvent.click(screen.getByRole('button', { name: en['settings.add'] }))
    const added = screen.getByRole('group', { name: 'Server 2' })
    fireEvent.change(within(added).getByLabelText(en['settings.provider']), { target: { value: 'local' } })
    const [, second] = screen.getAllByRole('group', { name: 'local' })
    if (second === undefined) throw new Error('expected the added server')
    fireEvent.change(within(second).getByLabelText(en['settings.progressUrl']), { target: { value: 'ftp://127.0.0.1/progress' } })
    fireEvent.change(within(second).getByLabelText(en['settings.apiKey']), { target: { value: 'key' } })
    act(() => { fireEvent.click(screen.getByRole('button', { name: en['settings.save'] })) })
    expect(within(second).getByLabelText(en['settings.provider']).getAttribute('aria-invalid')).toBe('true')
    expect(within(second).getByLabelText(en['settings.progressUrl']).getAttribute('aria-invalid')).toBe('true')
    expect(within(second).getByText(en['settings.apiKey.invalid'])).toBeTruthy()
    expect(m.form.mutate).not.toHaveBeenCalled()
    expect(m.store.set).not.toHaveBeenCalled()
    m.rendered.unmount()
    m.page.dispose()
  })
})
