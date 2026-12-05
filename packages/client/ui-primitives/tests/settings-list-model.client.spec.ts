/**
 * Record-list fields of the staged form model: how rows draft, which cells block a save,
 * what the save writes, and how write-only cells reach the credential store.
 */

import { describe, expect, it, vi } from 'vitest'
import {
  SettingsCredentials, SettingsFormModel, settingsNumberField, settingsTextField,
  type SettingsCredentialRemote, type SettingsFormScope, type SettingsFormScopeSnapshot, type SettingsListSpec,
} from '../src/client/index.ts'

interface Database { id: string; description?: string; user: string; passwordEnv: string; extra?: string }
interface Section { databases: Database[]; maxRows?: number }

function stubScope(snapshot: Partial<SettingsFormScopeSnapshot<Section>>) {
  let current: SettingsFormScopeSnapshot<Section> = {
    status: 'ready', value: undefined, base: undefined, user: undefined, writable: true, revision: 3, ...snapshot,
  }
  const listeners = new Set<() => void>()
  const mutate = vi.fn<SettingsFormScope<Section>['mutate']>(() => Promise.resolve(true))
  const scope: SettingsFormScope<Section> = {
    getSnapshot: () => current,
    subscribe: (listener) => { listeners.add(listener); return () => { listeners.delete(listener) } },
    mutate,
  }
  return {
    scope, mutate, listeners,
    publish: (next: Partial<SettingsFormScopeSnapshot<Section>>) => {
      current = { ...current, ...next }
      for (const listener of listeners) listener()
    },
  }
}

function credentialsHost(configured: Record<string, boolean> = {}) {
  const describe = vi.fn<SettingsCredentialRemote['describe']>(refs => Promise.resolve({
    ok: true, value: Object.fromEntries(refs.map(ref => [ref, { configured: configured[ref] ?? false }])),
  }))
  const set = vi.fn<SettingsCredentialRemote['set']>((ref) => {
    configured[ref] = true
    return Promise.resolve({ ok: true })
  })
  return { describe, set, credentials: new SettingsCredentials({ describe, set }) }
}

function databases(credentials: SettingsCredentials): SettingsListSpec {
  return {
    field: 'databases',
    columns: [
      { ...settingsTextField('id', { required: true, pattern: /^[a-z]+$/u }), unique: true },
      settingsTextField('description'),
      settingsTextField('user', { required: true }),
      { ...settingsTextField('passwordEnv', { required: true }), suggest: { from: 'id', value: text => `DB_${text.toUpperCase()}_PASSWORD` } },
    ],
    secrets: [{ field: 'password', ref: 'passwordEnv', credentials }],
  }
}

const HR: Database = { id: 'hr', user: 'reporter', passwordEnv: 'DB_HR_PASSWORD', extra: 'kept' }
const SALES: Database = { id: 'sales', description: 'Sales data', user: 'analyst', passwordEnv: 'DB_SALES_PASSWORD' }

function mount(value: Section = { databases: [HR, SALES] }, user: Partial<Section> = {}) {
  const host = stubScope({ value, base: { databases: [] }, user })
  const keys = credentialsHost({ DB_HR_PASSWORD: true })
  const form = new SettingsFormModel(host.scope, [databases(keys.credentials), settingsNumberField('maxRows', { min: 1, max: 100, integer: true })])
  const store = form.bind(() => ({ shell: form.shell(), list: form.list('databases') }))
  const rows = () => store.getSnapshot().list.rows
  return { host, keys, form, store, rows, actions: form.actions(), list: form.listActions() }
}

describe('SettingsFormModel record lists', () => {
  it('shows stored records as rows and reads the credential state of their references', async () => {
    const m = mount()
    expect(m.rows().map(row => [row.key, row.cells.id?.text, row.cells.description?.text, row.cells.password?.text])).toEqual([
      ['0', 'hr', '', ''], ['1', 'sales', 'Sales data', ''],
    ])
    expect(m.store.getSnapshot().list.overridden).toBe(false)
    expect(m.keys.describe).toHaveBeenCalledWith(['DB_HR_PASSWORD', 'DB_SALES_PASSWORD'])
    await vi.waitFor(() => { expect(m.rows()[0]?.cells.password?.configured).toBe(true) })
    expect(m.rows()[1]?.cells.password?.configured).toBe(false)
    expect(m.rows()[0]?.cells.id?.configured).toBeUndefined()
    expect(m.store.getSnapshot().shell.dirty).toBe(false)
    m.form.dispose()
  })

  it('stages cell edits, keeps keys it does not edit, and writes the whole list once', async () => {
    const m = mount()
    m.list.editCell('databases', '0', 'description', '  Human resources ')
    m.list.editCell('databases', '1', 'description', '')
    expect(m.rows().map(row => row.key)).toEqual(['0', '1'])
    expect(m.store.getSnapshot().list.overridden).toBe(true)
    expect(m.store.getSnapshot().shell).toMatchObject({ dirty: true, invalid: false })
    await m.form.save()
    expect(m.host.mutate).toHaveBeenCalledWith([{
      op: 'set', path: ['databases'], value: [
        { ...HR, description: 'Human resources' },
        { id: 'sales', user: 'analyst', passwordEnv: 'DB_SALES_PASSWORD' },
      ],
    }], 3)
    expect(m.store.getSnapshot().shell.dirty).toBe(false)
    m.form.dispose()
  })

  it('treats an edit back to the stored text as no change', () => {
    const m = mount({ databases: [HR] }, { databases: [HR] })
    m.list.editCell('databases', '0', 'user', 'someone')
    m.list.editCell('databases', '0', 'user', 'reporter')
    expect(m.store.getSnapshot().shell.dirty).toBe(false)
    expect(m.store.getSnapshot().list.overridden).toBe(true)
    m.form.dispose()
  })

  it('adds rows whose reference follows the id until it is edited by hand, and removes rows', async () => {
    const m = mount({ databases: [HR] })
    m.list.addRow('databases')
    const added = m.rows()[1]?.key ?? ''
    expect(added).toMatch(/^added-/u)
    m.list.editCell('databases', added, 'id', 'fin')
    expect(m.rows()[1]?.cells.passwordEnv?.text).toBe('DB_FIN_PASSWORD')
    m.list.editCell('databases', added, 'id', 'finance')
    expect(m.rows()[1]?.cells.passwordEnv?.text).toBe('DB_FINANCE_PASSWORD')
    m.list.editCell('databases', added, 'passwordEnv', 'FIN_PW')
    m.list.editCell('databases', added, 'id', 'fi')
    expect(m.rows()[1]?.cells.passwordEnv?.text).toBe('FIN_PW')
    m.list.editCell('databases', '0', 'id', 'people')
    expect(m.rows()[0]?.cells.passwordEnv?.text).toBe('DB_HR_PASSWORD')
    m.list.editCell('databases', added, 'user', 'auditor')
    m.list.removeRow('databases', '0')
    await m.form.save()
    expect(m.host.mutate).toHaveBeenCalledWith([{ op: 'set', path: ['databases'], value: [{ id: 'fi', user: 'auditor', passwordEnv: 'FIN_PW' }] }], 3)
    m.form.dispose()
  })

  it('marks missing, malformed, and repeated cells invalid and refuses to save', async () => {
    const m = mount()
    m.list.addRow('databases')
    const added = m.rows()[2]?.key ?? ''
    m.list.editCell('databases', added, 'id', 'hr')
    let state = m.store.getSnapshot()
    expect(state.list.invalid).toBe(true)
    expect(state.shell.invalid).toBe(true)
    expect(state.list.rows.map(row => row.cells.id?.invalid)).toEqual([true, false, true])
    expect(state.list.rows.map(row => row.cells.id?.repeated)).toEqual([true, undefined, true])
    expect(state.list.rows[2]?.cells.user).toEqual({ text: '', invalid: true })
    m.list.editCell('databases', added, 'id', 'Bad Id')
    state = m.store.getSnapshot()
    expect(state.list.rows.map(row => row.cells.id?.invalid)).toEqual([false, false, true])
    expect(state.list.rows.map(row => row.cells.id?.repeated)).toEqual([undefined, undefined, undefined])
    await m.form.save()
    expect(m.host.mutate).not.toHaveBeenCalled()
    m.form.dispose()
  })

  it('stores a typed password under the row reference after the list lands, then shows it as set', async () => {
    const m = mount()
    await vi.waitFor(() => { expect(m.rows()[1]?.cells.password?.configured).toBe(false) })
    m.list.editCell('databases', '1', 'password', '  s3cret  ')
    expect(m.store.getSnapshot().shell.dirty).toBe(true)
    await m.form.save()
    expect(m.host.mutate).not.toHaveBeenCalled()
    expect(m.keys.set).toHaveBeenCalledWith('DB_SALES_PASSWORD', 's3cret')
    expect(m.rows()[1]?.cells.password).toEqual({ text: '', invalid: false, configured: true })
    m.form.dispose()
  })

  it('refuses a password typed in a row without a reference', () => {
    const host = stubScope({ value: { databases: [] }, base: {}, user: {} })
    const keys = credentialsHost()
    const optional: SettingsListSpec = {
      field: 'databases',
      columns: [settingsTextField('passwordEnv')],
      secrets: [{ field: 'password', ref: 'passwordEnv', credentials: keys.credentials }],
    }
    const form = new SettingsFormModel(host.scope, [optional])
    form.listActions().addRow('databases')
    const key = form.list('databases').rows[0]?.key ?? ''
    form.listActions().editCell('databases', key, 'password', 'typed')
    expect(form.list('databases').rows[0]?.cells.password).toEqual({ text: 'typed', invalid: true, configured: undefined })
    expect(form.shell().invalid).toBe(true)
    form.dispose()
  })

  it('resets the list to the composition layer, and an edit after the reset starts from those rows', async () => {
    const m = mount({ databases: [HR, SALES] }, { databases: [HR, SALES] })
    m.host.publish({ base: { databases: [HR] } })
    expect(m.store.getSnapshot().list.overridden).toBe(true)
    m.actions.resetField('databases')
    expect(m.rows().map(row => row.cells.id?.text)).toEqual(['hr'])
    expect(m.store.getSnapshot().list.overridden).toBe(false)
    await m.form.save()
    expect(m.host.mutate).toHaveBeenCalledWith([{ op: 'unset', path: ['databases'] }], 3)
    m.host.publish({ value: { databases: [HR, SALES] }, user: { databases: [HR, SALES] } })
    m.actions.resetField('databases')
    m.list.editCell('databases', '0', 'user', 'other')
    expect(m.rows().map(row => row.cells.user?.text)).toEqual(['other'])
    expect(m.store.getSnapshot().list.overridden).toBe(true)
    m.form.dispose()
  })

  it('writes nothing for a reset of a list the user layer does not hold', () => {
    const m = mount()
    m.actions.resetField('databases')
    expect(m.store.getSnapshot().shell.dirty).toBe(false)
    m.form.dispose()
  })

  it('seeds no rows from a missing or malformed section and keeps scalar fields working beside the list', async () => {
    const host = stubScope({ value: { databases: 'oops' as never, maxRows: 5 }, base: {}, user: {} })
    const keys = credentialsHost()
    const form = new SettingsFormModel(host.scope, [databases(keys.credentials), settingsNumberField('maxRows', { min: 1, max: 100, integer: true })])
    expect(form.list('databases').rows).toEqual([])
    host.publish({ value: { databases: ['oops' as never, { ...HR, passwordEnv: 7 as never }], maxRows: 5 } })
    expect(form.list('databases').rows.map(row => row.cells.id?.text)).toEqual(['', 'hr'])
    expect(keys.describe).not.toHaveBeenCalled()
    for (const [text, invalid] of [['2.5', true], ['0', true], ['101', true], ['40', false]] as const) {
      form.actions().edit('maxRows', text)
      expect(form.field('maxRows').invalid).toBe(invalid)
    }
    await form.save()
    expect(host.mutate).toHaveBeenCalledWith([{ op: 'set', path: ['maxRows'], value: 40 }], 3)
    expect(() => form.list('maxRows')).toThrow('plugin card has no list field maxRows')
    form.dispose()
    expect(host.listeners.size).toBe(0)
  })

  it('writes a list the section does not hold yet, without write-only columns', async () => {
    const host = stubScope({ value: { maxRows: 5 } as never, base: {}, user: {} })
    const plain: SettingsListSpec = { field: 'databases', columns: [settingsTextField('id', { required: true })] }
    const form = new SettingsFormModel(host.scope, [plain])
    expect(form.list('databases')).toEqual({ rows: [], overridden: false, invalid: false })
    form.listActions().addRow('databases')
    const key = form.list('databases').rows[0]?.key ?? ''
    expect(form.list('databases').rows[0]?.cells).toEqual({ id: { text: '', invalid: true } })
    form.listActions().editCell('databases', key, 'id', 'hr')
    expect(form.list('databases').overridden).toBe(true)
    await form.save()
    expect(host.mutate).toHaveBeenCalledWith([{ op: 'set', path: ['databases'], value: [{ id: 'hr' }] }], 3)
    form.dispose()
  })

  it('keeps a scalar write-only control beside a list and stores only a filled draft', async () => {
    const host = stubScope({ value: { databases: [] }, base: {}, user: {} })
    const write = vi.fn((_text: string) => Promise.resolve(true))
    const form = new SettingsFormModel(host.scope, [settingsNumberField('maxRows')], [{ field: 'token', write }])
    expect(form.field('token')).toEqual({ text: '', overridden: false, invalid: false })
    form.actions().edit('token', '   ')
    expect(form.field('token').text).toBe('   ')
    await form.save()
    expect(write).not.toHaveBeenCalled()
    form.actions().edit('token', ' abc ')
    form.actions().save()
    await vi.waitFor(() => { expect(write).toHaveBeenCalledWith('abc') })
    form.dispose()
  })

  it('discards staged rows', () => {
    const m = mount()
    m.list.removeRow('databases', '0')
    expect(m.rows()).toHaveLength(1)
    m.actions.discard()
    expect(m.rows()).toHaveLength(2)
    m.form.dispose()
  })
})
