/**
 * The staged form model behind a plugin's settings page.
 *
 * A card stages what the user types and writes it only when they save. Each
 * settings write is a durable, revision-fenced document mutation, so a control
 * that committed as it settled turned one edit into a write the user never
 * asked for and could not preview; staged text makes what is on screen exactly
 * what a save would store.
 *
 * A field shows its effective value — the user layer over the composition
 * layer over the schema default — and whether the user layer carries it. That
 * presence, not a value comparison, is what marks a field overridden: an
 * override equal to the composition default is still an override.
 *
 * A record-list field stages its rows the same way: rows, cells, and added or
 * removed records stay drafts until the save writes the whole array.
 */

import { createSnapshotStore, type SnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { SettingsCredentials } from './credentials.ts'
import {
  cellText, checkRows, editRow, sameJson, seedRows,
  type SettingsListCellState, type SettingsListSpec, type SettingsListState, type StagedRow,
} from './list-rows.ts'

/** What the model reads of one Host entry's form. */
export interface SettingsFormScopeSnapshot<T> {
  /** `ready` while the Host serves the entry to this client; the form renders nothing otherwise. */
  status: 'loading' | 'ready' | 'unavailable'
  /** Last accepted schema-resolved section; undefined before the first acceptance. */
  value: T | undefined
  /** Composition layer the value resolves over: what a field reverts to once cleared. */
  base: unknown
  /** Raw user layer as stored; a field's PRESENCE here is what marks it overridden. */
  user: unknown
  /** Whether the Host document accepts writes. */
  writable: boolean
  /** Revision the snapshot was read at; a save fences its mutation with the revision its drafts started from. */
  revision: number | undefined
}

/** One path edit a save sends, as the shared configuration form's `mutate` accepts it. */
export type SettingsFormPathOp =
  | { op: 'set'; path: readonly string[]; value: unknown }
  | { op: 'unset'; path: readonly string[] }

/** The entry form the model stages over: the reads and the atomic write of the form `ui-settings` shares per Host entry. */
export interface SettingsFormScope<T> {
  /** @returns the current sync snapshot. */
  getSnapshot(): SettingsFormScopeSnapshot<T>
  /**
   * Observe snapshot replacements.
   * @param listener - invoked after each snapshot change.
   * @returns the disposer removing this listener.
   */
  subscribe(listener: () => void): () => void
  /**
   * Apply ordered field edits in one revision-fenced write.
   * @param ops - the edits, in staging order.
   * @param expectedRevision - the revision the drafts were staged against, when known.
   * @returns true for Host acceptance, false for refusal, after any recovery read.
   */
  mutate(ops: readonly SettingsFormPathOp[], expectedRevision?: number): Promise<boolean>
}

/** The write one field's staged text performs when the card is saved. */
export type SettingsFieldWrite =
  | { kind: 'set'; value: unknown }
  | { kind: 'clear' }

/** How one section field converts between its stored value and its draft text. */
export interface SettingsFieldSpec {
  /** Field name inside the namespace section. */
  field: string
  /** Render a stored value as draft text; the empty string when the section carries none. */
  format: (value: unknown) => string
  /**
   * The write this draft text stages, or undefined when the text is not a
   * value this field accepts — which blocks the save rather than discarding it.
   */
  parse: (text: string) => SettingsFieldWrite | undefined
}

/**
 * A control whose value is written outside the settings section. A credential
 * literal never rides a response, so its draft has nothing to seed from: it is
 * blank until typed, and a blank draft writes nothing.
 */
export interface SettingsSecretSpec {
  /** Field name addressing this control inside the card's form. */
  field: string
  /** Write the staged text; resolves to whether the Host accepted it. */
  write: (text: string) => Promise<boolean>
}

/** One field as a card's control renders it. */
export interface SettingsFieldState {
  /** Draft text the control renders. */
  text: string
  /**
   * Whether saving would leave a user-layer entry for this field. A staged
   * edit answers for itself, so the badge previews the save rather than
   * reporting a state the pending edit already contradicts.
   */
  overridden: boolean
  /** Whether the draft is not a value this field accepts, which blocks saving. */
  invalid: boolean
}

/** Form state every plugin card shares. */
export interface SettingsFormShell {
  /** False while the namespace is not served to this client; the card renders nothing. */
  available: boolean
  /** Whether the Host document accepts writes. */
  writable: boolean
  /** Whether the form holds edits that a save would write. */
  dirty: boolean
  /** Whether any staged draft is invalid, which blocks the save. */
  invalid: boolean
  /** Whether a save is crossing the wire. */
  saving: boolean
  /** Whether the last save did not land as staged; cleared by the next edit or save. */
  failed: boolean
}

/** The write actions every plugin card's slot entry injects. */
export interface SettingsFormActions {
  /** Stage draft text for one field. */
  edit: (field: string, text: string) => void
  /** Stage a clear, so saving lets the field re-inherit the composition layer. */
  resetField: (field: string) => void
  /** Write every staged edit, then re-seed from what the Host accepted. */
  save: () => void
  /** Drop every staged edit. */
  discard: () => void
}

/** The row actions a page with a record-list field injects. */
export interface SettingsListActions {
  /** Stage draft text for one cell of one row. */
  editCell: (field: string, row: string, column: string, text: string) => void
  /** Stage a new row with blank cells at the end of the list. */
  addRow: (field: string) => void
  /** Stage the removal of one row. */
  removeRow: (field: string, row: string) => void
}

/** One field's staged edit. */
type StagedEdit =
  | {
    readonly kind: 'text'
    /** Draft text the control renders. */
    readonly text: string
    /** True when this edit clears the field whatever text it shows. */
    readonly clear: boolean
  }
  | {
    readonly kind: 'list'
    /** Drafted rows of a record-list field. */
    readonly rows: StagedRow[]
    /** True when this edit clears the field and the rows show the composition layer. */
    readonly clear: boolean
  }

/** Range rules of {@link settingsNumberField}. */
export interface SettingsNumberRules {
  /** Smallest accepted value. */
  min?: number
  /** Largest accepted value. */
  max?: number
  /** Whether only whole numbers are accepted. */
  integer?: boolean
}

/** Rules of {@link settingsTextField}. */
export interface SettingsTextRules {
  /** Pattern the trimmed text must match. */
  pattern?: RegExp
  /**
   * Check the trimmed text further, as an address parser does.
   * @param text - the trimmed, non-empty draft.
   * @returns whether the field accepts it.
   */
  check?: (text: string) => boolean
  /** Whether an empty draft is invalid instead of clearing the field. */
  required?: boolean
}

/** One staged edit resolved into the write a save performs. */
interface PlannedWrite {
  /** Field this entry writes. */
  field: string
  /**
   * Perform the write and report whether the Host holds the staged value
   * afterwards; undefined when the draft is not a value the field accepts.
   */
  run?: () => Promise<boolean>
  op?: SettingsFormPathOp
}

/**
 * A number field. An empty draft clears the field; any other draft that is
 * not a finite number within `rules` blocks the save.
 * @param field - field name inside the namespace section.
 * @param rules - the accepted range and whether only whole numbers are accepted.
 * @returns the field's conversion spec.
 */
export function settingsNumberField(field: string, rules: SettingsNumberRules = {}): SettingsFieldSpec {
  return {
    field,
    // A section that carries no number for this field renders empty rather
    // than as a value nobody chose.
    format: value => typeof value === 'number' ? String(value) : '',
    parse: (text) => {
      const trimmed = text.trim()
      if (trimmed === '') return { kind: 'clear' }
      const parsed = Number(trimmed)
      const accepted = Number.isFinite(parsed) && (rules.integer !== true || Number.isInteger(parsed))
        && parsed >= (rules.min ?? -Infinity) && parsed <= (rules.max ?? Infinity)
      return accepted ? { kind: 'set', value: parsed } : undefined
    },
  }
}

/**
 * A free-text field. An empty draft clears the field, so emptying the control
 * and saving is the same gesture as resetting it, unless `rules.required`
 * makes an empty draft invalid.
 * @param field - field name inside the namespace section.
 * @param rules - the pattern and the check the trimmed text must pass, and whether it is required.
 * @returns the field's conversion spec.
 */
export function settingsTextField(field: string, rules: SettingsTextRules = {}): SettingsFieldSpec {
  return {
    field,
    format: value => typeof value === 'string' ? value : '',
    parse: (text) => {
      const trimmed = text.trim()
      if (trimmed === '') return rules.required === true ? undefined : { kind: 'clear' }
      const accepted = (rules.pattern?.test(trimmed) ?? true) && (rules.check?.(trimmed) ?? true)
      return accepted ? { kind: 'set', value: trimmed } : undefined
    },
  }
}

/**
 * Stages one card's edits over one settings namespace and writes them on save.
 *
 * The form publishes through a snapshot store because slot components read
 * through a snapshot selector, while both the scope and the local drafts
 * change underneath; every projection is rebuilt from the two together.
 */
export class SettingsFormModel<T> {
  private readonly specs: Map<string, SettingsFieldSpec>
  private readonly listSpecs: Map<string, SettingsListSpec>
  private readonly secretSpecs: Map<string, SettingsSecretSpec>
  private readonly staged = new Map<string, StagedEdit>()
  private readonly listeners = new Set<() => void>()
  private baseline: SettingsFormScopeSnapshot<T> | undefined
  private readonly unsubscribe: (() => void)[]
  private saving = false
  private failed = false
  private addedRows = 0

  /**
   * @param scope - the shared configuration form for this card's namespace.
   * @param specs - the section fields this card edits, scalar and record-list.
   * @param secrets - the card's write-only controls, written outside the section.
   */
  constructor(
    private readonly scope: SettingsFormScope<T>,
    specs: (SettingsFieldSpec | SettingsListSpec)[],
    secrets: SettingsSecretSpec[] = [],
  ) {
    this.specs = new Map(specs.flatMap(spec => 'columns' in spec ? [] : [[spec.field, spec] as const]))
    this.listSpecs = new Map(specs.flatMap(spec => 'columns' in spec ? [[spec.field, spec] as const] : []))
    this.secretSpecs = new Map(secrets.map(spec => [spec.field, spec]))
    const credentials = new Set<SettingsCredentials>()
    for (const list of this.listSpecs.values()) for (const secret of list.secrets ?? []) credentials.add(secret.credentials)
    this.unsubscribe = [
      scope.subscribe(() => {
        this.observeCredentials()
        this.publish()
      }),
      ...[...credentials].map(source => source.subscribe(() => { this.publish() })),
    ]
    this.observeCredentials()
  }

  /**
   * Publish a projection of this form, rebuilt whenever the scope or a draft changes.
   * @param project - build the card's state from the form's current reads.
   * @returns the store the card's component reads through its bound selector.
   */
  bind<S>(project: () => S): SnapshotStore<S> {
    const store = createSnapshotStore(project())
    this.listeners.add(() => { store.set(project()) })
    return store
  }

  /**
   * Read the card-level state: what the Host serves, and what a save would do.
   * @returns the form state every card shares.
   */
  shell(): SettingsFormShell {
    const snapshot = this.scope.getSnapshot()
    const plan = this.plan()
    return {
      available: snapshot.status === 'ready',
      writable: snapshot.writable,
      dirty: plan.length > 0,
      invalid: plan.some(item => item.run === undefined && item.op === undefined),
      saving: this.saving,
      failed: this.failed,
    }
  }

  /**
   * Read one control's state.
   * @param field - field name of a section field or of a write-only control.
   * @returns the draft text, whether a save would leave an override, and whether it is invalid.
   */
  field(field: string): SettingsFieldState {
    const staged = this.staged.get(field)
    if (this.secretSpecs.has(field)) {
      return { text: staged?.kind === 'text' ? staged.text : '', overridden: false, invalid: false }
    }
    const spec = this.spec(field)
    if (staged?.kind !== 'text') {
      return { text: spec.format(this.sectionValue(field)), overridden: this.stored(field), invalid: false }
    }
    const write = staged.clear ? { kind: 'clear' as const } : spec.parse(staged.text)
    return {
      text: staged.text,
      overridden: write?.kind === 'set',
      invalid: write === undefined,
    }
  }

  /**
   * Read one record-list control's state: its rows, each cell's draft, and the credential state of write-only cells.
   * @param field - field name of a record-list field.
   * @returns the rows, whether a save would leave an override, and whether any cell is invalid.
   */
  list(field: string): SettingsListState {
    const spec = this.listSpec(field)
    const staged = this.staged.get(field)
    const rows = staged?.kind === 'list' ? staged.rows : seedRows(spec, this.sectionValue(field))
    const checked = checkRows(spec, rows)
    const secrets = new Map((spec.secrets ?? []).map(secret => [secret.field, secret]))
    const columns = [...spec.columns.map(column => column.field), ...secrets.keys()]
    return {
      rows: rows.map((row, index) => ({
        key: row.key,
        cells: Object.fromEntries(columns.map((column): [string, SettingsListCellState] => {
          const text = cellText(row, column)
          const invalid = checked.invalid[index]?.has(column) === true
          const secret = secrets.get(column)
          if (secret === undefined) {
            return [column, checked.repeated[index]?.has(column) === true ? { text, invalid, repeated: true } : { text, invalid }]
          }
          const ref = checked.refs[index]?.get(column)
          return [column, { text, invalid, configured: ref === undefined ? undefined : secret.credentials.configured(ref) }]
        })),
      })),
      overridden: staged?.kind === 'list' ? !staged.clear && (this.stored(field) || this.listChanged(field, checked.records)) : this.stored(field),
      invalid: checked.records === undefined,
    }
  }

  /**
   * Build the edit, reset, save, and discard actions bound to this form.
   * @returns the actions a card's slot entry injects.
   */
  actions(): SettingsFormActions {
    return {
      edit: (field, text) => { this.stage(field, { kind: 'text', text, clear: false }) },
      resetField: (field) => {
        const list = this.listSpecs.get(field)
        this.stage(field, list === undefined
          ? { kind: 'text', text: this.spec(field).format(this.baseValue(field)), clear: true }
          : { kind: 'list', rows: seedRows(list, this.baseValue(field)), clear: true })
      },
      save: () => { void this.save() },
      discard: () => {
        if (this.staged.size === 0 && !this.failed) return
        this.staged.clear()
        this.baseline = undefined
        this.failed = false
        this.publish()
      },
    }
  }

  /**
   * Build the row actions of this form's record-list fields.
   * @returns the actions a card with a record list injects beside {@link actions}.
   */
  listActions(): SettingsListActions {
    return {
      editCell: (field, row, column, text) => {
        const spec = this.listSpec(field)
        this.stageRows(field, rows => rows.map(candidate => candidate.key === row ? editRow(spec, candidate, column, text) : candidate))
      },
      addRow: (field) => {
        const key = `added-${String(++this.addedRows)}`
        this.stageRows(field, rows => [...rows, { key, base: {}, cells: {}, added: true }])
      },
      removeRow: (field, row) => { this.stageRows(field, rows => rows.filter(candidate => candidate.key !== row)) },
    }
  }

  /**
   * Write every staged edit, then re-seed from what the Host accepted.
   *
   * The Host is the only authority on whether a value was accepted — its
   * validators own the constraints no schema can express — so the outcome is
   * read back from the section rather than predicted here. A save that did not
   * land keeps its drafts, so the user can correct them instead of retyping.
   * @returns settlement after every write and the read-back.
   */
  async save(): Promise<void> {
    const plan = this.plan()
    if (!plan.length || this.saving || !this.scope.getSnapshot().writable
      || plan.some(item => item.run === undefined && item.op === undefined)) return
    this.saving = true
    this.failed = false
    this.publish()
    try {
      const ops = plan.flatMap(item => item.op === undefined ? [] : [item.op])
      let landed = !ops.length || await this.scope.mutate(ops, this.baseline?.revision)
      if (!landed) { this.failed = true; return }
      for (const item of plan) if (item.run) landed = await item.run() && landed
      if (landed) { this.staged.clear(); this.baseline = undefined }
      this.failed = !landed
    } catch (_error) {
      this.failed = true
    } finally {
      this.saving = false
      this.publish()
    }
  }

  /** Release the form's accepted-value and credential subscriptions. */
  dispose(): void {
    for (const off of this.unsubscribe) off()
    this.listeners.clear()
  }

  /**
   * Every staged edit a save would write. An entry whose draft is not a value
   * its field accepts carries no write: the form is still dirty, and the save
   * refuses rather than dropping the edit.
   * @returns the planned writes, in the order the fields were staged.
   */
  private plan(): PlannedWrite[] {
    const plan: PlannedWrite[] = []
    for (const [field, staged] of this.staged) {
      if (staged.kind === 'list') {
        plan.push(...this.planList(field, staged.rows, staged.clear))
        continue
      }
      const secret = this.secretSpecs.get(field)
      if (secret !== undefined) {
        const value = staged.text.trim()
        if (value !== '') plan.push({ field, run: () => secret.write(value) })
        continue
      }
      const spec = this.spec(field)
      if (staged.clear) {
        if (this.stored(field)) plan.push({ field, op: { op: 'unset', path: [field] } })
        continue
      }
      if (staged.text === spec.format(this.sectionValue(field))) continue
      const write = spec.parse(staged.text)
      if (write === undefined) plan.push({ field })
      else if (write.kind === 'clear') plan.push({ field, op: { op: 'unset', path: [field] } })
      else plan.push({ field, op: { op: 'set', path: [field], value: write.value } })
    }
    return plan
  }

  /**
   * The writes of one staged record list: the whole array when it differs from
   * the section, then one credential write per filled write-only cell.
   */
  private planList(field: string, rows: readonly StagedRow[], clear: boolean): PlannedWrite[] {
    if (clear) return this.stored(field) ? [{ field, op: { op: 'unset', path: [field] } }] : []
    const checked = checkRows(this.listSpec(field), rows)
    if (checked.records === undefined) return [{ field }]
    const records = checked.records
    return [
      ...this.listChanged(field, records) ? [{ field, op: { op: 'set' as const, path: [field], value: records } }] : [],
      ...checked.secrets.map(({ secret, ref, value }) => ({ field, run: () => secret.credentials.write(ref, value) })),
    ]
  }

  private listChanged(field: string, records: readonly Record<string, unknown>[] | undefined): boolean {
    return records === undefined || !sameJson(records, this.sectionValue(field) ?? [])
  }

  private stage(field: string, edit: StagedEdit): void {
    this.baseline ??= this.scope.getSnapshot()
    this.staged.set(field, edit)
    this.failed = false
    this.publish()
  }

  /** Stage a change of one list's rows, starting from its staged rows or, before any edit, its stored records. */
  private stageRows(field: string, change: (rows: StagedRow[]) => StagedRow[]): void {
    const staged = this.staged.get(field)
    const rows = staged?.kind === 'list' ? staged.rows : seedRows(this.listSpec(field), this.sectionValue(field))
    this.stage(field, { kind: 'list', rows: change(rows), clear: false })
  }

  /** Ask each list's credentials about the references its stored records name. */
  private observeCredentials(): void {
    for (const spec of this.listSpecs.values()) {
      const records = seedRows(spec, this.sectionValue(spec.field)).map(row => row.base)
      for (const secret of spec.secrets ?? []) {
        secret.credentials.observe(records.flatMap((record) => {
          const ref = record[secret.ref]
          return typeof ref === 'string' ? [ref] : []
        }))
      }
    }
  }

  private spec(field: string): SettingsFieldSpec {
    const spec = this.specs.get(field)
    // Every call site names a field this card declared; a missing one is a
    // wiring mistake that must not degrade into a silently inert control.
    if (spec === undefined) throw new Error(`plugin card has no field ${field}`)
    return spec
  }

  private listSpec(field: string): SettingsListSpec {
    const spec = this.listSpecs.get(field)
    if (spec === undefined) throw new Error(`plugin card has no list field ${field}`)
    return spec
  }

  private snapshotOf(): SettingsFormScopeSnapshot<T> {
    return this.scope.getSnapshot()
  }

  private sectionValue(field: string): unknown {
    return (this.snapshotOf().value as Record<string, unknown> | undefined)?.[field]
  }

  private baseValue(field: string): unknown {
    return (this.snapshotOf().base as Record<string, unknown> | undefined)?.[field]
  }

  private userLayer(): Record<string, unknown> | undefined {
    return this.snapshotOf().user as Record<string, unknown> | undefined
  }

  private stored(field: string): boolean {
    const user = this.userLayer()
    return user !== undefined && Object.hasOwn(user, field)
  }

  private publish(): void {
    for (const listener of this.listeners) listener()
  }
}
