// @vitest-environment jsdom
/** The record-list control: rows as labelled groups, staged cell edits, and the add, remove, and reset controls. */

import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SettingsListField, type SettingsListFieldProps, type SettingsListState } from '../src/client/index.ts'

afterEach(cleanup)

const STATE: SettingsListState = {
  overridden: false,
  invalid: true,
  rows: [
    {
      key: '0',
      cells: {
        id: { text: 'hr', invalid: false },
        url: { text: 'http:/bad', invalid: true },
        password: { text: '', invalid: false, configured: true },
      },
    },
    {
      key: 'added-1',
      cells: {
        id: { text: 'hr', invalid: true, repeated: true },
        url: { text: '', invalid: false },
        password: { text: 'typed', invalid: true },
      },
    },
  ],
}

function props(overrides: Partial<SettingsListFieldProps> = {}): SettingsListFieldProps {
  return {
    id: 'dbs',
    label: 'Databases',
    hint: 'Each database the tools can query.',
    columns: [
      { field: 'id', label: 'Id', placeholder: 'hr' },
      { field: 'url', label: 'Address', hint: 'Where the server listens.', numeric: true },
      { field: 'password', label: 'Password', hint: 'Leave blank to keep it.', secret: { configured: 'Set', unset: 'Not set', invalid: 'Name a reference first.' } },
    ],
    state: STATE,
    labels: { add: 'Add database', remove: 'Remove', empty: 'No databases yet.', invalid: 'Enter a valid value.', repeated: 'Another database uses this id.', overridden: 'Changed', reset: 'Reset' },
    rowLabel: (row, index) => row.cells.id?.text || `Database ${String(index + 1)}`,
    disabled: false,
    onEdit: vi.fn(),
    onAdd: vi.fn(),
    onRemove: vi.fn(),
    onReset: vi.fn(),
    ...overrides,
  }
}

describe('SettingsListField', () => {
  it('renders one labelled group per row with its cells and their states', () => {
    render(<SettingsListField {...props()} />)
    const list = screen.getByRole('group', { name: 'Databases' })
    expect(within(list).getByText('Each database the tools can query.')).toBeTruthy()
    const first = within(list).getAllByRole('group', { name: 'hr' })[0]!
    expect(within(first).getByLabelText('Id')).toHaveProperty('value', 'hr')
    expect(within(first).getByLabelText('Id').getAttribute('placeholder')).toBe('hr')
    const address = within(first).getByLabelText('Address')
    expect(address.getAttribute('aria-invalid')).toBe('true')
    expect(address.getAttribute('inputmode')).toBe('numeric')
    expect(within(first).getByText('Enter a valid value.')).toBeTruthy()
    expect(within(first).getByText('Set')).toBeTruthy()
    expect(within(first).getByLabelText('Password')).toHaveProperty('type', 'password')
    const second = within(list).getAllByRole('group', { name: 'hr' })[1]!
    expect(within(second).getByLabelText('Id').getAttribute('aria-invalid')).toBe('true')
    expect(within(second).getByText('Another database uses this id.')).toBeTruthy()
    expect(within(second).queryByText('Enter a valid value.')).toBeNull()
    expect(within(second).queryByText('Set')).toBeNull()
    expect(within(second).queryByText('Not set')).toBeNull()
    expect(within(second).getByText('Name a reference first.')).toBeTruthy()
    expect(within(second).getByLabelText('Password').getAttribute('aria-invalid')).toBe('true')
    expect(screen.queryByText('Changed')).toBeNull()
  })

  it('reports edits, additions, and removals by row key', () => {
    const p = props()
    render(<SettingsListField {...p} />)
    const second = screen.getAllByRole('group', { name: 'hr' })[1]!
    fireEvent.change(within(second).getByLabelText('Id'), { target: { value: 'sales' } })
    fireEvent.change(within(second).getByLabelText('Password'), { target: { value: 'pw' } })
    fireEvent.click(within(second).getByRole('button', { name: 'Remove' }))
    fireEvent.click(screen.getByRole('button', { name: 'Add database' }))
    expect(p.onEdit).toHaveBeenNthCalledWith(1, 'added-1', 'id', 'sales')
    expect(p.onEdit).toHaveBeenNthCalledWith(2, 'added-1', 'password', 'pw')
    expect(p.onRemove).toHaveBeenCalledWith('added-1')
    expect(p.onAdd).toHaveBeenCalledTimes(1)
  })

  it('shows the empty line, the unset tag, and the reset of an overridden list', () => {
    const p = props({
      hint: undefined as never,
      state: {
        overridden: true, invalid: false,
        rows: [{ key: '0', cells: { id: { text: 'hr', invalid: false }, password: { text: '', invalid: false, configured: false } } }],
      },
      columns: [{ field: 'id', label: 'Id' }, { field: 'password', label: 'Password', secret: { configured: 'Set', unset: 'Not set', invalid: 'x' } }],
    })
    const { rerender } = render(<SettingsListField {...p} />)
    expect(screen.getByText('Not set')).toBeTruthy()
    expect(screen.queryByText('Each database the tools can query.')).toBeNull()
    expect(screen.getByText('Changed')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }))
    expect(p.onReset).toHaveBeenCalledTimes(1)
    rerender(<SettingsListField {...p} state={{ overridden: false, invalid: false, rows: [] }} />)
    expect(screen.getByText('No databases yet.')).toBeTruthy()
  })

  it('refuses a column view that names no cell of its rows', () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    expect(() => render(<SettingsListField {...props({ columns: [{ field: 'missing', label: 'Missing' }] })} />))
      .toThrow('settings list dbs has no column missing')
    quiet.mockRestore()
  })

  it('disables every control while the form is not writable', () => {
    render(<SettingsListField {...props({ disabled: true })} />)
    for (const input of screen.getAllByRole('textbox')) expect(input).toHaveProperty('disabled', true)
    for (const button of screen.getAllByRole('button')) expect(button).toHaveProperty('disabled', true)
  })
})
