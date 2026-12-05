/**
 * The control of a record-list settings field: one group per record with a
 * labelled input per column, a remove control per row, and an add control
 * under the rows. Like every settings control it only stages drafts; the
 * form's save writes the whole list.
 */

import type { ReactNode } from 'react'
import { Button } from '../Button.tsx'
import { Tag } from '../Tag.tsx'
import { SettingsSecretField, SettingsValueField } from './fields.tsx'
import type { SettingsListRowState, SettingsListState } from './list-rows.ts'
import fieldCss from './fields.module.css'
import css from './list-field.module.css'

/** How one column renders in every row. */
export interface SettingsListColumnView {
  /** Column key, as the list field's spec names it. */
  field: string
  /** Visible label. */
  label: string
  /** One-line explanation under the input. */
  hint?: string
  /** Placeholder shown while the cell is empty. */
  placeholder?: string
  /** Hints a numeric keypad. */
  numeric?: boolean
  /** Present for a write-only column: the copy of its configured and not-set states. */
  secret?: {
    /** Tag shown while the Host reports a credential under the row's reference. */
    configured: string
    /** Tag shown while the Host reports none. */
    unset: string
    /** Copy shown while a value is typed without a reference to store it under. */
    invalid: string
  }
}

/** The copy the list control renders, from the owning plugin's dictionary. */
export interface SettingsListFieldLabels {
  /** The add control. */
  add: string
  /** The remove control of each row; the row's group name gives it context. */
  remove: string
  /** Shown while the list has no rows. */
  empty: string
  /** Shown under a cell whose draft the column does not accept. */
  invalid: string
  /** Shown instead under a cell whose value another row holds in a column that must not repeat. */
  repeated: string
  /** The overridden badge of the whole list. */
  overridden: string
  /** The control that stages a reset of the whole list. */
  reset: string
}

/** Props of {@link SettingsListField}. */
export interface SettingsListFieldProps {
  /** Stable id prefix for the labels and controls. */
  id: string
  /** Visible label of the list. */
  label: string
  /** One-line explanation under the label. */
  hint?: string
  /** Columns in display order. */
  columns: readonly SettingsListColumnView[]
  /** The list as the form model projects it. */
  state: SettingsListState
  /** The list's copy. */
  labels: SettingsListFieldLabels
  /**
   * Name one row for its group label.
   * @param row - the row.
   * @param index - its position.
   * @returns the visible group label.
   */
  rowLabel: (row: SettingsListRowState, index: number) => string
  /** Disables every control (read-only document, or a save in progress). */
  disabled: boolean
  /** Stage draft text for one cell. */
  onEdit: (row: string, column: string, text: string) => void
  /** Stage a new row. */
  onAdd: () => void
  /** Stage the removal of one row. */
  onRemove: (row: string) => void
  /** Stage a reset of the whole list to the composition layer. */
  onReset: () => void
}

/**
 * Render one cell. A cell never reports an override of its own, so its reset is the list's.
 * @param props - the list's props.
 * @param row - the cell's row.
 * @param column - the cell's column.
 * @returns the labelled input.
 * @throws Error when the column names no cell of the row, a view that does not match its list spec.
 */
function cell(props: SettingsListFieldProps, row: SettingsListRowState, column: SettingsListColumnView): ReactNode {
  const state = row.cells[column.field]
  if (state === undefined) throw new Error(`settings list ${props.id} has no column ${column.field}`)
  const id = `${props.id}-${row.key}-${column.field}`
  const onEdit = (text: string): void => { props.onEdit(row.key, column.field, text) }
  if (column.secret !== undefined) {
    const configured = state.configured
    return (
      <SettingsSecretField key={column.field} id={id} label={column.label} hint={column.hint ?? ''} text={state.text}
        configured={configured === true}
        stateLabel={configured === undefined ? undefined : configured ? column.secret.configured : column.secret.unset}
        invalid={state.invalid} invalidLabel={column.secret.invalid}
        disabled={props.disabled} onEdit={onEdit} />
    )
  }
  return (
    <SettingsValueField key={column.field} id={id} label={column.label}
      {...column.hint === undefined ? {} : { hint: column.hint }}
      {...column.placeholder === undefined ? {} : { placeholder: column.placeholder }}
      {...column.numeric === true ? { numeric: true } : {}}
      text={state.text} overridden={false} invalid={state.invalid}
      overriddenLabel={props.labels.overridden} resetLabel={props.labels.reset}
      invalidLabel={state.repeated === true ? props.labels.repeated : props.labels.invalid}
      disabled={props.disabled} onEdit={onEdit} onReset={props.onReset} />
  )
}

/**
 * Render a record-list field.
 * @param props - the list's copy, columns, rows, and row actions.
 * @returns the labelled list with its add control.
 */
export function SettingsListField(props: SettingsListFieldProps) {
  const { labels, state } = props
  const labelId = `${props.id}-label`
  return (
    <div className={css.list} role="group" aria-labelledby={labelId}>
      <div className={fieldCss.head}>
        <span id={labelId} className={fieldCss.label}>{props.label}</span>
        {state.overridden
          ? (
            <span className={fieldCss.badges}>
              <Tag tone="neutral">{labels.overridden}</Tag>
              <button type="button" className={fieldCss.reset} disabled={props.disabled} onClick={props.onReset}>{labels.reset}</button>
            </span>
          )
          : null}
      </div>
      {props.hint === undefined ? null : <p className={fieldCss.hint}>{props.hint}</p>}
      {state.rows.length === 0 ? <p className={css.empty}>{labels.empty}</p> : null}
      {state.rows.map((row, index) => {
        const rowLabelId = `${props.id}-${row.key}-label`
        return (
          <div key={row.key} className={css.row} role="group" aria-labelledby={rowLabelId}>
            <div className={css.rowHead}>
              <span id={rowLabelId} className={css.rowLabel}>{props.rowLabel(row, index)}</span>
              <Button size="sm" variant="ghost" disabled={props.disabled} onClick={() => { props.onRemove(row.key) }}>
                {labels.remove}
              </Button>
            </div>
            {props.columns.map(column => cell(props, row, column))}
          </div>
        )
      })}
      <div className={css.footer}>
        <Button size="sm" variant="outline" disabled={props.disabled} onClick={props.onAdd}>{labels.add}</Button>
      </div>
    </div>
  )
}
