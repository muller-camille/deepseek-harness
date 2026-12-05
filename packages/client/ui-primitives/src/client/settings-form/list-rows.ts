/**
 * Record-list fields of a settings form: a section field holding an array of
 * records, drafted row by row. Each row keeps the stored record it started
 * from, so keys no column edits survive a save, and every cell is parsed by
 * its column the way a scalar field's draft is.
 */

import type { SettingsCredentials } from './credentials.ts'
import type { SettingsFieldSpec, SettingsFieldWrite } from './form-model.ts'

/** One column of a record list; `field` names the key inside each record. */
export interface SettingsListColumnSpec extends SettingsFieldSpec {
  /** Whether two records may not hold the same value here; every repeating cell is invalid. */
  unique?: boolean
  /**
   * Fill this column in a row added since the draft began from another column's
   * text, while the cell is empty or still holds the previous suggestion.
   */
  suggest?: {
    /** Key of the column whose text the suggestion follows. */
    from: string
    /**
     * Build the suggestion.
     * @param text - the other column's draft text.
     * @returns this column's suggested text.
     */
    value: (text: string) => string
  }
}

/**
 * A write-only column whose text is stored as a credential under the
 * reference another column of the same row names, never inside the record.
 * A blank cell writes nothing and keeps the stored credential.
 */
export interface SettingsListSecretSpec {
  /** Key addressing this column's cells. */
  field: string
  /** Key of the column whose value names the credential reference. */
  ref: string
  /** Configured state of the references, and the write that stores a value. */
  credentials: SettingsCredentials
}

/** A section field holding an array of records. */
export interface SettingsListSpec {
  /** Field name inside the namespace section. */
  field: string
  /** The record keys the rows edit, in display order. */
  columns: SettingsListColumnSpec[]
  /** Write-only columns stored outside the section. */
  secrets?: SettingsListSecretSpec[]
}

/** One cell as a list control renders it. */
export interface SettingsListCellState {
  /** Draft text. */
  text: string
  /** Whether the draft is not a value the column accepts, which blocks saving. */
  invalid: boolean
  /** Present and true when another row holds the same value in this unique column; such a cell is also invalid. */
  repeated?: true
  /**
   * For a write-only column: whether the Host reports a credential under the
   * row's reference; undefined while unknown or for other columns.
   */
  configured?: boolean | undefined
}

/** One row as a list control renders it. */
export interface SettingsListRowState {
  /** Stable identity for rendering; not part of the stored record. */
  key: string
  /** Cells by column key, write-only columns included. */
  cells: Readonly<Record<string, SettingsListCellState>>
}

/** One record-list field as its control renders it. */
export interface SettingsListState {
  /** Rows in order. */
  rows: readonly SettingsListRowState[]
  /** Whether saving would leave a user-layer entry for this field. */
  overridden: boolean
  /** Whether any cell is invalid, which blocks saving. */
  invalid: boolean
}

/** One drafted row. */
export interface StagedRow {
  /** Rendering identity; rows seeded from a stored list use their index. */
  key: string
  /** The stored record the row started from. */
  base: Readonly<Record<string, unknown>>
  /** Draft text by column key, write-only columns included; a key without an entry is blank. */
  cells: Readonly<Record<string, string>>
  /** Whether the row was added in this draft, so suggestions fill its cells. */
  added: boolean
}

/** A credential a save stores after the list itself lands. */
export interface ListSecretWrite {
  /** The column that stores it. */
  secret: SettingsListSecretSpec
  /** Reference the row names. */
  ref: string
  /** Trimmed text to store. */
  value: string
}

/** The rows checked against their columns. */
export interface CheckedList {
  /** The records a save writes, or undefined while any cell is invalid. */
  records: Record<string, unknown>[] | undefined
  /** Invalid cell keys per row, in row order. */
  invalid: ReadonlySet<string>[]
  /** Cell keys per row whose value another row repeats in a unique column; each is also invalid. */
  repeated: ReadonlySet<string>[]
  /** References per row, from the secret columns' reference columns. */
  refs: Map<string, string>[]
  /** Credentials the staged secret cells store. */
  secrets: ListSecretWrite[]
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Draft rows from a stored list. Write-only cells start blank.
 * @param spec - the list field.
 * @param value - the stored array; anything else seeds no rows.
 * @returns one row per stored record, keyed by its index.
 */
export function seedRows(spec: SettingsListSpec, value: unknown): StagedRow[] {
  const records = Array.isArray(value) ? value : []
  return records.map((record: unknown, index) => {
    const base = isRecord(record) ? record : {}
    const cells = Object.fromEntries(spec.columns.map(column => [column.field, column.format(base[column.field])]))
    return { key: String(index), base, cells, added: false }
  })
}

/**
 * Read one cell's draft.
 * @param row - the drafted row.
 * @param key - the column key.
 * @returns the draft text, empty when the row holds none for the key.
 */
export function cellText(row: StagedRow, key: string): string {
  return row.cells[key] ?? ''
}

/**
 * Stage new text in one cell, then refresh the suggestions that follow it in an added row.
 * @param spec - the list field.
 * @param row - the row before the edit.
 * @param column - key of the edited cell.
 * @param text - the new draft text.
 * @returns the edited row.
 */
export function editRow(spec: SettingsListSpec, row: StagedRow, column: string, text: string): StagedRow {
  const cells = { ...row.cells, [column]: text }
  if (row.added) {
    for (const follower of spec.columns) {
      const suggest = follower.suggest
      if (suggest?.from !== column) continue
      const current = cellText(row, follower.field)
      if (current === '' || current === suggest.value(cellText(row, column))) cells[follower.field] = suggest.value(text)
    }
  }
  return { ...row, cells }
}

/**
 * Parse every cell, mark repeated unique values, and collect the credential writes of filled secret cells.
 * @param spec - the list field.
 * @param rows - the drafted rows.
 * @returns the records a save writes when every cell is valid, and per-row diagnostics.
 */
export function checkRows(spec: SettingsListSpec, rows: readonly StagedRow[]): CheckedList {
  const invalid = rows.map(() => new Set<string>())
  const repeated = rows.map(() => new Set<string>())
  const writes = rows.map(row => new Map<string, SettingsFieldWrite | undefined>(
    spec.columns.map(column => [column.field, column.parse(cellText(row, column.field))]),
  ))
  const records = rows.map((row, index) => {
    const record: Record<string, unknown> = { ...row.base }
    for (const column of spec.columns) {
      const write = writes[index]?.get(column.field)
      if (write === undefined) invalid[index]?.add(column.field)
      else if (write.kind === 'set') record[column.field] = write.value
      else Reflect.deleteProperty(record, column.field)
    }
    return record
  })
  for (const column of spec.columns) {
    if (column.unique !== true) continue
    const seen = new Map<string, number[]>()
    records.forEach((record, index) => {
      if (!Object.hasOwn(record, column.field) || invalid[index]?.has(column.field)) return
      const value = JSON.stringify(record[column.field])
      seen.set(value, [...seen.get(value) ?? [], index])
    })
    for (const indexes of seen.values()) {
      if (indexes.length < 2) continue
      for (const index of indexes) {
        invalid[index]?.add(column.field)
        repeated[index]?.add(column.field)
      }
    }
  }
  const refs = records.map(record => new Map((spec.secrets ?? []).flatMap((secret) => {
    const ref = record[secret.ref]
    return typeof ref === 'string' ? [[secret.field, ref] as const] : []
  })))
  const secrets: ListSecretWrite[] = []
  rows.forEach((row, index) => {
    for (const secret of spec.secrets ?? []) {
      const value = cellText(row, secret.field).trim()
      if (value === '') continue
      const ref = refs[index]?.get(secret.field)
      if (ref === undefined) invalid[index]?.add(secret.field)
      else secrets.push({ secret, ref, value })
    }
  })
  return { records: invalid.some(cells => cells.size > 0) ? undefined : records, invalid, repeated, refs, secrets }
}

/**
 * Compare two JSON values, object keys in order.
 * @param left - one value.
 * @param right - the other value.
 * @returns whether both serialize identically.
 */
export function sameJson(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right)
}
