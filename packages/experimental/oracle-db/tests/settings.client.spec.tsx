// @vitest-environment jsdom
/** The Oracle database row page: its registration and unload, the credential refresh, and the summary and page views. */

import { Context } from '@deepseek-ai/cordis'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { bindSnapshotSelector, makeTranslate, stubConfigForm, TestRemote } from '@deepseek-ai/dsh-client-test-runtime'
import { SettingsListPageForm, type SettingsCredentialRemote, type SettingsListPageInjected } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { SlotRegistry } from '@deepseek-ai/dsh-client-ui-renderer/client'
import { apply, inject } from '../src/client/index.ts'
import { en, NS, zh } from '../src/client/locales.ts'
import { OracleSettings, type OracleSettingsProps } from '../src/client/OracleSettings.tsx'
import { ORACLE_SETTINGS } from '../src/client/settings.ts'
import { suggestedPasswordEnv } from '../src/settings-rules.ts'

afterEach(cleanup)

interface OracleSection {
  databases: { id: string; description?: string; connectString: string; user: string; passwordEnv: string }[]
  maxRows: number
  queryTimeoutMs: number
  poolMax: number
  maxCellChars: number
  maxOutputChars: number
}

const HR = { id: 'hr', description: 'Staff', connectString: 'dbhost:1521/ORCLPDB1', user: 'reporter', passwordEnv: 'ORACLE_HR_PASSWORD' }
const SECTION: OracleSection = {
  databases: [HR], maxRows: 200, queryTimeoutMs: 60_000, poolMax: 2, maxCellChars: 1_000, maxOutputChars: 50_000,
}
const KEY = '@deepseek-ai/dsh-oracle-db#oracle-db'

function credentials() {
  const describe = vi.fn<SettingsCredentialRemote['describe']>(refs => Promise.resolve({
    ok: true, value: Object.fromEntries(refs.map(ref => [ref, { configured: ref === 'ORACLE_HR_PASSWORD' }])),
  }))
  const set = vi.fn<SettingsCredentialRemote['set']>(() => Promise.resolve({ ok: true }))
  return { describe, set }
}

async function bench(withCredentials = true) {
  const ctx = new Context()
  const form = stubConfigForm<OracleSection>()
  ctx.provide('configForms', {
    get: (name: string) => {
      if (name !== 'oracle-db') throw new Error(`no form expected for the entry ${name}`)
      return form.scope
    },
  } as never)
  const store = credentials()
  const remote = new TestRemote(ctx, withCredentials ? { credentials: store } : {})
  await ctx.plugin(SlotRegistry)
  ctx.slots.register({ name: 'root', children: { 'plugins.row.config': { kind: 'keyed', scope: 'root' } } } as never, () => null)
  ctx.provide('locale', new LocaleRuntime(ctx))
  ctx.locale.setLocale('en')
  const fiber = ctx.plugin({ inject: [...inject], apply })
  await fiber.await()
  const entry = () => ctx.slots.entries('plugins.row.config').find(candidate => candidate.options.key === KEY)
  return { ctx, form, store, remote, fiber, entry }
}

describe('oracle-db browser plugin', () => {
  it('registers the row page over the oracle-db entry, refreshes a password stored elsewhere, and unregisters on unload', async () => {
    const b = await bench()
    expect(inject).toEqual(['slots', 'locale', 'configForms', 'remote'])
    expect(b.entry()?.component).toBe(OracleSettings)
    const hooks = (b.entry()?.inject?.() as Partial<SettingsListPageInjected> | undefined)?.hooks
    if (hooks === undefined) throw new Error('expected the row page face')
    b.form.publish({ status: 'ready', value: SECTION, base: SECTION, user: {}, writable: true, revision: 1 })
    await vi.waitFor(() => { expect(hooks.listPage.getSnapshot().list.rows[0]?.cells.password?.configured).toBe(true) })
    expect(b.store.describe).toHaveBeenCalledTimes(1)
    b.remote.emit('credentials/reference-updated', ['ORACLE_HR_PASSWORD'])
    await vi.waitFor(() => { expect(b.store.describe).toHaveBeenCalledTimes(2) })

    await b.fiber.dispose()
    expect(b.entry()).toBeUndefined()
    expect(b.form.listenerCount()).toBe(0)
    b.remote.emit('credentials/reference-updated', ['ORACLE_HR_PASSWORD'])
    expect(b.store.describe).toHaveBeenCalledTimes(2)
    await b.ctx.fiber.dispose()
  })

  it('offers the row page only while the credentials Remote is mounted, and resolves its copy in the active language', async () => {
    const b = await bench(false)
    expect(b.entry()).toBeUndefined()
    b.remote.provideNamespaces({ credentials: credentials() })
    await vi.waitFor(() => { expect(b.entry()?.component).toBe(OracleSettings) })
    expect(b.ctx.locale.bind(NS)('summary.other', { count: 3 })).toBe('3 databases')
    b.ctx.locale.setLocale('zh')
    expect(b.ctx.locale.bind(NS)('summary.other', { count: 3 })).toBe(zh['summary.other'].replace('{count}', '3'))
    await b.ctx.fiber.dispose()
  })
})

function mount(view: 'page' | 'summary', section?: OracleSection) {
  const form = stubConfigForm<OracleSection>()
  if (section !== undefined) form.publish({ status: 'ready', value: section, base: section, user: {}, writable: true, revision: 4 })
  const store = credentials()
  const page = new SettingsListPageForm(form.scope, ORACLE_SETTINGS, store)
  const { hooks, ...actions } = page.inject()
  const props = { view, ...actions, useListPage: bindSnapshotSelector(hooks.listPage), t: makeTranslate(en) } as OracleSettingsProps
  return { form, store, page, rendered: render(<OracleSettings {...props} />) }
}

describe('OracleSettings', () => {
  it('counts the databases in the summary view, and shows nothing while the Host does not serve the row', () => {
    const cases: [OracleSection | undefined, string][] = [
      [undefined, ''],
      [{ ...SECTION, databases: [] }, 'No databases'],
      [SECTION, '1 database'],
      [{ ...SECTION, databases: [HR, { ...HR, id: 'sales' }] }, '2 databases'],
    ]
    for (const [section, text] of cases) {
      const m = mount('summary', section)
      expect(m.rendered.container.textContent).toBe(text)
      m.rendered.unmount()
      m.page.dispose()
    }
  })

  it('edits the databases and limits, suggests the password reference of an added database, and saves the password beside the list', async () => {
    const m = mount('page', SECTION)
    expect(screen.getByText(en['settings.databases.hint'])).toBeTruthy()
    expect(screen.getByLabelText(en['settings.queryTimeoutMs']).getAttribute('inputmode')).toBe('numeric')
    const hr = screen.getByRole('group', { name: 'hr' })
    expect(await within(hr).findByText(en['settings.password.stored'])).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: en['settings.add'] }))
    const added = screen.getByRole('group', { name: 'Database 2' })
    expect(within(added).getByLabelText(en['settings.id']).getAttribute('placeholder')).toBe('hr')
    fireEvent.change(within(added).getByLabelText(en['settings.id']), { target: { value: 'sales-eu' } })
    const sales = screen.getByRole('group', { name: 'sales-eu' })
    expect(within(sales).getByLabelText(en['settings.passwordEnv'])).toHaveProperty('value', 'ORACLE_SALES_EU_PASSWORD')
    fireEvent.change(within(sales).getByLabelText(en['settings.connectString']), { target: { value: 'salesdb/SALES' } })
    fireEvent.change(within(sales).getByLabelText(en['settings.user']), { target: { value: 'analyst' } })
    fireEvent.change(within(sales).getByLabelText(en['settings.password']), { target: { value: 'pw' } })
    fireEvent.change(screen.getByLabelText(en['settings.maxRows']), { target: { value: '50' } })
    fireEvent.click(screen.getByRole('button', { name: en['settings.save'] }))
    await vi.waitFor(() => { expect(m.store.set).toHaveBeenCalledWith('ORACLE_SALES_EU_PASSWORD', 'pw') })
    expect(m.form.mutate).toHaveBeenCalledWith([
      { op: 'set', path: ['databases'], value: [HR, { id: 'sales-eu', connectString: 'salesdb/SALES', user: 'analyst', passwordEnv: 'ORACLE_SALES_EU_PASSWORD' }] },
      { op: 'set', path: ['maxRows'], value: 50 },
    ], 4)
    m.rendered.unmount()
    m.page.dispose()
    expect(m.form.listenerCount()).toBe(0)
  })

  it('marks a repeated or malformed id and a limit out of range, and saves nothing', () => {
    const m = mount('page', SECTION)
    fireEvent.click(screen.getByRole('button', { name: en['settings.add'] }))
    const added = screen.getByRole('group', { name: 'Database 2' })
    fireEvent.change(within(added).getByLabelText(en['settings.id']), { target: { value: 'hr' } })
    fireEvent.change(screen.getByLabelText(en['settings.poolMax']), { target: { value: '17' } })
    act(() => { fireEvent.click(screen.getByRole('button', { name: en['settings.save'] })) })
    expect(screen.getAllByRole('group', { name: 'hr' }).map(group => within(group).getByLabelText(en['settings.id']).getAttribute('aria-invalid')))
      .toEqual(['true', 'true'])
    expect(screen.getByLabelText(en['settings.poolMax']).getAttribute('aria-invalid')).toBe('true')
    fireEvent.change(within(screen.getAllByRole('group', { name: 'hr' })[1] as HTMLElement).getByLabelText(en['settings.id']), { target: { value: '9x' } })
    expect(screen.getByRole('group', { name: '9x' })).toBeTruthy()
    expect(within(screen.getByRole('group', { name: '9x' })).getByLabelText(en['settings.id']).getAttribute('aria-invalid')).toBe('true')
    expect(m.form.mutate).not.toHaveBeenCalled()
    m.rendered.unmount()
    m.page.dispose()
  })
})

it('suggests a password reference a credential reference can hold', () => {
  expect(suggestedPasswordEnv('hr')).toBe('ORACLE_HR_PASSWORD')
  expect(suggestedPasswordEnv('sales-eu')).toBe('ORACLE_SALES_EU_PASSWORD')
})
