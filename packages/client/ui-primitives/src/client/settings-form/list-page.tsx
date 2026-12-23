/**
 * The body of a record-list settings page: the form frame around one record
 * list and the scalar fields under it, rendered from the state and actions of
 * a {@link SettingsListPageForm}, and the one-line summary of the same list.
 */

import { useCallback, useId, type ReactNode } from 'react'
import { SettingsValueField } from './fields.tsx'
import type { SettingsFieldState } from './form-model.ts'
import { SettingsListField, type SettingsListColumnView, type SettingsListFieldLabels } from './list-field.tsx'
import type { SettingsListPageActions, SettingsListPageState } from './list-page-form.ts'
import type { SettingsListRowState } from './list-rows.ts'
import { SettingsForm, type SettingsFormLabels } from './SettingsForm.tsx'

/** One piece of a record-list page's copy: a label of the form frame or of the list. */
export type SettingsListPageCopyKey = keyof SettingsFormLabels | keyof SettingsListFieldLabels

/** How one scalar field renders. */
export interface SettingsListPageFieldView {
  /** Field name, as the page spec names it. */
  field: string
  /** Visible label. */
  label: string
  /** One-line explanation under the input. */
  hint?: string
  /** Hints a numeric keypad. */
  numeric?: boolean
}

/** Props of {@link SettingsListPage}. */
export interface SettingsListPageProps {
  /** The page state. */
  state: SettingsListPageState
  /** The page's write actions. */
  actions: SettingsListPageActions
  /**
   * Read the copy of the form frame, the list, and the fields from the owning plugin's dictionary.
   * @param key - the piece of copy.
   * @returns the localized text.
   */
  copy: (key: SettingsListPageCopyKey) => string
  /** How the list renders. */
  list: {
    /** Field name of the list, as the page spec names it. */
    field: string
    /** Visible label. */
    label: string
    /** One-line explanation under the label. */
    hint?: string
    /** Columns in display order. */
    columns: readonly SettingsListColumnView[]
    /** Column whose trimmed text names each row. */
    nameColumn: string
    /**
     * Name a row whose naming cell is empty.
     * @param index - the row's position from 0.
     * @returns the visible group label.
     */
    unnamed: (index: number) => string
  }
  /** Scalar fields in display order. */
  fields: readonly SettingsListPageFieldView[]
}

/**
 * Read one scalar field's state.
 * @param state - the page state.
 * @param field - the field name a view names.
 * @returns the field's state.
 * @throws Error when the page state has no such field, a view that does not match its page spec.
 */
function fieldState(state: SettingsListPageState, field: string): SettingsFieldState {
  const value = state.fields[field]
  if (value === undefined) throw /* plain-error: a view naming a field its page spec lacks is a wiring defect. */ new Error(`settings page has no field ${field}`)
  return value
}

/**
 * Read every piece of a page's copy.
 * @param copy - the owning plugin's reader.
 * @returns the labels of the form frame and the list.
 */
function pageLabels(copy: SettingsListPageProps['copy']): SettingsFormLabels & SettingsListFieldLabels {
  return {
    unavailable: copy('unavailable'), readOnly: copy('readOnly'), saveFailed: copy('saveFailed'), save: copy('save'), saving: copy('saving'),
    add: copy('add'), remove: copy('remove'), empty: copy('empty'), invalid: copy('invalid'), repeated: copy('repeated'), overridden: copy('overridden'), reset: copy('reset'),
  }
}

/**
 * Render a record-list settings page. Every control is disabled while the
 * document is read-only or a save is crossing the wire.
 * @param props - the page state, its actions, its copy, and the list and field views.
 * @returns the form.
 */
export function SettingsListPage(props: SettingsListPageProps) {
  const { state, actions, list } = props
  const { editCell, addRow, removeRow, resetField } = actions
  const { field: listField, nameColumn, unnamed } = list
  const id = useId()
  const disabled = !state.writable || state.saving
  const labels = pageLabels(props.copy)
  const rowLabel = useCallback((row: SettingsListRowState, index: number): string => {
    const name = row.cells[nameColumn]?.text.trim() ?? ''
    return name === '' ? unnamed(index) : name
  }, [nameColumn, unnamed])
  const editListCell = useCallback((row: string, column: string, text: string): void => {
    editCell(listField, row, column, text)
  }, [editCell, listField])
  const addListRow = useCallback((): void => { addRow(listField) }, [addRow, listField])
  const removeListRow = useCallback((row: string): void => { removeRow(listField, row) }, [removeRow, listField])
  const resetList = useCallback((): void => { resetField(listField) }, [resetField, listField])
  return (
    <SettingsForm labels={labels} state={state} onSave={actions.save} onDiscard={actions.discard}>
      <SettingsListField id={`${id}-${listField}`} label={list.label} {...list.hint === undefined ? {} : { hint: list.hint }}
        columns={list.columns} state={state.list} labels={labels} rowLabel={rowLabel} disabled={disabled}
        onEdit={editListCell} onAdd={addListRow} onRemove={removeListRow} onReset={resetList} />
      {props.fields.map(view => (
        <ListPageValueField key={view.field} id={`${id}-${view.field}`} view={view} state={fieldState(state, view.field)}
          labels={labels} disabled={disabled} edit={actions.edit} resetField={resetField} />
      ))}
    </SettingsForm>
  )
}

/** Props of {@link ListPageValueField}. */
interface ListPageValueFieldProps {
  /** Control id. */
  id: string
  /** How the field renders. */
  view: SettingsListPageFieldView
  /** The field's state. */
  state: SettingsFieldState
  /** The page's labels. */
  labels: SettingsFormLabels & SettingsListFieldLabels
  /** Disable edits. */
  disabled: boolean
  /** The page's edit action. */
  edit: SettingsListPageActions['edit']
  /** The page's reset action. */
  resetField: SettingsListPageActions['resetField']
}

/**
 * Render one scalar field of a record-list page.
 * @param props - the field's view and state, and the page's labels and actions.
 * @returns the labelled input.
 */
function ListPageValueField({ id, view, state, labels, disabled, edit, resetField }: ListPageValueFieldProps): ReactNode {
  const { field } = view
  const onEdit = useCallback((text: string): void => { edit(field, text) }, [edit, field])
  const onReset = useCallback((): void => { resetField(field) }, [resetField, field])
  return (
    <SettingsValueField id={id} label={view.label}
      {...view.hint === undefined ? {} : { hint: view.hint }}
      {...view.numeric === true ? { numeric: true } : {}}
      text={state.text} overridden={state.overridden} invalid={state.invalid}
      overriddenLabel={labels.overridden} resetLabel={labels.reset} invalidLabel={labels.invalid}
      disabled={disabled} onEdit={onEdit} onReset={onReset} />
  )
}

/** Props of {@link SettingsListRow}. */
export interface SettingsListRowProps extends SettingsListPageProps {
  /** The view the host surface asks for: a one-line summary of the list, or the page body. */
  view: 'summary' | 'page'
  /**
   * Read the summary line.
   * @param count - the number of records the list holds.
   * @returns the localized line.
   */
  summary: (count: number) => string
}

/**
 * Render a record-list settings page, or its summary line.
 * @param props - the view, the summary copy, and the page props.
 * @returns the page body; for the summary view, the summary line, or nothing while the settings are unavailable.
 */
export function SettingsListRow(props: SettingsListRowProps): ReactNode {
  if (props.view === 'page') return <SettingsListPage {...props} />
  return props.state.available ? props.summary(props.state.list.rows.length) : null
}
