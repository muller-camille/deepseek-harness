// @vitest-environment jsdom
/** A record-list settings page: the staged list and fields through one form, the credential state it owns, and its body. */

import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  SettingsListPage, SettingsListPageForm, SettingsListRow, settingsNumberField, settingsTextField,
  type SettingsCredentialRemote, type SettingsFormScope, type SettingsFormScopeSnapshot, type SettingsListPageProps,
  type SettingsListPageCopyKey, type SettingsListPageSpec,
} from '../src/client/index.ts'

afterEach(cleanup)

interface Section { servers: { name: string; keyEnv?: string }[]; timeoutMs: number; retries: number }

function stubScope(value: Section, writable = true) {
  const listeners = new Set<() => void>()
  const snapshot: SettingsFormScopeSnapshot<Section> = { status: 'ready', value, base: {}, user: {}, writable, revision: 1 }
  const mutate = vi.fn<SettingsFormScope<Section>['mutate']>(() => Promise.resolve(true))
  const scope: SettingsFormScope<Section> = {
    getSnapshot: () => snapshot,
    subscribe: (listener) => { listeners.add(listener); return () => { listeners.delete(listener) } },
    mutate,
  }
  return { scope, mutate, listeners }
}

function remote() {
  const describe = vi.fn<SettingsCredentialRemote['describe']>(refs => Promise.resolve({
    ok: true, value: Object.fromEntries(refs.map(ref => [ref, { configured: ref === 'A_KEY' }])),
  }))
  const set = vi.fn<SettingsCredentialRemote['set']>(() => Promise.resolve({ ok: true }))
  return { describe, set }
}

const SPEC: SettingsListPageSpec = {
  list: {
    field: 'servers',
    columns: [{ ...settingsTextField('name', { required: true }), unique: true }, settingsTextField('keyEnv')],
    secrets: [{ field: 'key', ref: 'keyEnv' }],
  },
  fields: [settingsNumberField('timeoutMs', { min: 1 }), settingsNumberField('retries')],
}

const SECTION: Section = { servers: [{ name: 'a', keyEnv: 'A_KEY' }, { name: 'b' }], timeoutMs: 500, retries: 2 }

describe('SettingsListPageForm', () => {
  it('projects the list and the fields, and stages both through one save', async () => {
    const host = stubScope(SECTION)
    const keys = remote()
    const page = new SettingsListPageForm(host.scope, SPEC, keys)
    const face = page.inject()
    const read = () => face.hooks.listPage.getSnapshot()
    expect(read().fields).toEqual({
      timeoutMs: { text: '500', overridden: false, invalid: false },
      retries: { text: '2', overridden: false, invalid: false },
    })
    await vi.waitFor(() => { expect(read().list.rows[0]?.cells.key?.configured).toBe(true) })
    face.editCell('servers', '1', 'name', 'c')
    face.edit('retries', '3')
    face.editCell('servers', '1', 'keyEnv', 'C_KEY')
    face.editCell('servers', '1', 'key', 'secret')
    face.save()
    await vi.waitFor(() => { expect(keys.set).toHaveBeenCalledWith('C_KEY', 'secret') })
    expect(host.mutate).toHaveBeenCalledWith([
      { op: 'set', path: ['servers'], value: [{ name: 'a', keyEnv: 'A_KEY' }, { name: 'c', keyEnv: 'C_KEY' }] },
      { op: 'set', path: ['retries'], value: 3 },
    ], 1)
    face.addRow('servers')
    face.removeRow('servers', '0')
    face.resetField('retries')
    face.discard()
    expect(read().list.rows).toHaveLength(2)
    page.dispose()
    expect(host.listeners.size).toBe(0)
  })

  it('re-reads a reference another surface changed, and only when it shows it', async () => {
    const keys = remote()
    const page = new SettingsListPageForm(stubScope(SECTION).scope, SPEC, keys)
    await vi.waitFor(() => { expect(keys.describe).toHaveBeenCalledTimes(1) })
    page.refreshCredential('OTHER')
    page.refreshCredential('A_KEY')
    await vi.waitFor(() => { expect(keys.describe).toHaveBeenCalledTimes(2) })
    expect(keys.describe).toHaveBeenLastCalledWith(['A_KEY'])
    page.dispose()
  })

  it('works without a credential store when the list has no write-only columns, and refuses one that has them', () => {
    const plain: SettingsListPageSpec = { list: { field: 'servers', columns: SPEC.list.columns }, fields: [] }
    const page = new SettingsListPageForm(stubScope(SECTION).scope, plain)
    expect(page.inject().hooks.listPage.getSnapshot().list.rows[1]?.cells).toEqual({
      name: { text: 'b', invalid: false }, keyEnv: { text: '', invalid: false },
    })
    page.refreshCredential('A_KEY')
    page.dispose()
    expect(() => new SettingsListPageForm(stubScope(SECTION).scope, SPEC))
      .toThrow('settings list servers has write-only columns but the page has no credential store')
  })
})

const COPY: Record<SettingsListPageCopyKey, string> = {
  unavailable: 'Unavailable.', readOnly: 'Read-only.', saveFailed: 'Not saved.', save: 'Save', saving: 'Saving…',
  add: 'Add server', remove: 'Remove', empty: 'No servers.', invalid: 'Invalid.', repeated: 'Repeated.', overridden: 'Changed', reset: 'Reset',
}

function pageProps(writable: boolean, fields: SettingsListPageProps['fields']) {
  const page = new SettingsListPageForm(stubScope(SECTION, writable).scope, SPEC, remote())
  const { hooks, ...actions } = page.inject()
  const spies = {
    editCell: vi.fn(actions.editCell), addRow: vi.fn(actions.addRow), removeRow: vi.fn(actions.removeRow),
    edit: vi.fn(actions.edit), resetField: vi.fn(actions.resetField),
  }
  const props: SettingsListPageProps = {
    state: hooks.listPage.getSnapshot(),
    actions: { ...actions, ...spies },
    copy: key => COPY[key],
    list: {
      field: 'servers', label: 'Servers', columns: [{ field: 'name', label: 'Name' }, { field: 'keyEnv', label: 'Key reference' }],
      nameColumn: 'name', unnamed: index => `Server ${String(index + 1)}`,
    },
    fields,
  }
  return { page, props, spies }
}

describe('SettingsListPage', () => {
  it('renders the list and the fields and routes every control to its action', () => {
    const { page, props, spies } = pageProps(true, [
      { field: 'timeoutMs', label: 'Timeout', hint: 'Milliseconds.', numeric: true },
      { field: 'retries', label: 'Retries' },
    ])
    render(<SettingsListPage {...props} list={{ ...props.list, hint: 'Each server.' }} />)
    expect(screen.getByText('Each server.')).toBeTruthy()
    expect(screen.getByText('Milliseconds.')).toBeTruthy()
    expect(screen.getByLabelText('Timeout').getAttribute('inputmode')).toBe('numeric')
    expect(screen.getByLabelText('Retries').getAttribute('inputmode')).toBeNull()
    const row = screen.getByRole('group', { name: 'b' })
    fireEvent.change(within(row).getByLabelText('Name'), { target: { value: 'c' } })
    fireEvent.click(within(row).getByRole('button', { name: 'Remove' }))
    fireEvent.click(screen.getByRole('button', { name: 'Add server' }))
    fireEvent.change(screen.getByLabelText('Retries'), { target: { value: '4' } })
    expect(spies.editCell).toHaveBeenCalledWith('servers', '1', 'name', 'c')
    expect(spies.removeRow).toHaveBeenCalledWith('servers', '1')
    expect(spies.addRow).toHaveBeenCalledWith('servers')
    expect(spies.edit).toHaveBeenCalledWith('retries', '4')
    page.dispose()
  })

  it('names a row by its naming cell, or by its position while that cell is empty or absent', () => {
    const { page, props } = pageProps(true, [])
    const state = { ...props.state, list: { ...props.state.list, rows: [
      { key: 'a', cells: { name: { text: '  ', invalid: false }, keyEnv: { text: '', invalid: false } } },
      { key: 'b', cells: { name: { text: ' b ', invalid: false }, keyEnv: { text: '', invalid: false } } },
    ] } }
    const { rerender } = render(<SettingsListPage {...props} state={state} />)
    expect(screen.getByRole('group', { name: 'Server 1' })).toBeTruthy()
    expect(screen.getByRole('group', { name: 'b' })).toBeTruthy()
    rerender(<SettingsListPage {...props} state={state} list={{ ...props.list, nameColumn: 'absent' }} />)
    expect(screen.getByRole('group', { name: 'Server 2' })).toBeTruthy()
    page.dispose()
  })

  it('offers the resets of an overridden list and field', () => {
    const { page, props, spies } = pageProps(true, [{ field: 'retries', label: 'Retries' }])
    const state = {
      ...props.state,
      list: { ...props.state.list, overridden: true },
      fields: { retries: { text: '2', overridden: true, invalid: false } },
    }
    render(<SettingsListPage {...props} state={state} />)
    const [listReset, fieldReset] = screen.getAllByRole('button', { name: 'Reset' })
    fireEvent.click(listReset as HTMLElement)
    fireEvent.click(fieldReset as HTMLElement)
    expect(spies.resetField.mock.calls).toEqual([['servers'], ['retries']])
    page.dispose()
  })

  it('disables every control on a read-only document', () => {
    const { page, props } = pageProps(false, [{ field: 'retries', label: 'Retries' }])
    render(<SettingsListPage {...props} />)
    expect(screen.getByText('Read-only.')).toBeTruthy()
    for (const input of screen.getAllByRole('textbox')) expect(input).toHaveProperty('disabled', true)
    expect(screen.getByRole('button', { name: 'Add server' })).toHaveProperty('disabled', true)
    page.dispose()
  })

  it('refuses a field view the page state does not hold', () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const { page, props } = pageProps(true, [{ field: 'missing', label: 'Missing' }])
    expect(() => render(<SettingsListPage {...props} />)).toThrow('settings page has no field missing')
    quiet.mockRestore()
    page.dispose()
  })
})

describe('SettingsListRow', () => {
  it('renders the page body, or the summary line of the record count, and nothing while the settings are unavailable', () => {
    const { page, props } = pageProps(true, [])
    const summary = vi.fn((count: number) => `${String(count)} servers`)
    const { container, rerender } = render(<SettingsListRow {...props} view="summary" summary={summary} />)
    expect(container.textContent).toBe('2 servers')
    rerender(<SettingsListRow {...props} view="summary" summary={summary} state={{ ...props.state, available: false }} />)
    expect(container.textContent).toBe('')
    rerender(<SettingsListRow {...props} view="page" summary={summary} />)
    expect(screen.getByRole('button', { name: 'Add server' })).toBeTruthy()
    expect(summary).toHaveBeenCalledTimes(1)
    page.dispose()
  })
})
