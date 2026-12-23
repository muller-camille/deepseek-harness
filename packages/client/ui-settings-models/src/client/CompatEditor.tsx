/**
 * The wire-compatibility fold of a provider card or a model row, built from
 * the `compat` object schema the owning namespace publishes. Each field
 * renders by its schema type: a boolean as a switch, a union of constants as a
 * select, a string or number as an input, and a nested object as a fold of
 * its own. A field of any other type, such as a dict of template arguments,
 * is listed read-only with its stored value so a stored setting stays
 * visible and survives edits to its neighbors. An unset field shows what
 * applies instead: the inherited value, or the adapter's automatic detection.
 * Clearing an input, choosing a select's first option, or resetting a switch
 * removes the field from the draft, and an emptied `compat` is removed too.
 */

import { Fragment, useCallback, useState } from 'react'
import type { ReactNode } from 'react'
import { Switch } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { ModelsKey } from './locales.ts'
import type { SettingsSchemaOperations } from './schema-operations.ts'
import { constChoices, fieldAt, isRecord, numberDraft, numberFailure, textOf, withField } from './schema-fields.ts'
import type { SchemaFieldFailure, SchemaNode } from './schema-fields.ts'
import styles from './ModelsSection.module.css'

/** How a field renders. */
type FieldKind = 'switch' | 'number' | 'text' | 'choice' | 'fold' | 'note'

/** One field of an object node with its path from the `compat` root. */
interface Field {
  key: string
  node: SchemaNode
  path: readonly string[]
  kind: FieldKind
  /** The constants a select offers, when the schema is a union of constants. */
  choices: readonly unknown[] | undefined
}

/** The rendering of a field's schema type. */
function kindOf(node: SchemaNode, choices: readonly unknown[] | undefined): FieldKind {
  if (node.type === 'boolean') return 'switch'
  if (node.type === 'number') return 'number'
  if (node.type === 'string') return 'text'
  if (node.type === 'object') return 'fold'
  return choices === undefined ? 'note' : 'choice'
}

/** The fields of an object node in schema order. */
function fieldsOf(node: SchemaNode, base: readonly string[]): Field[] {
  /* v8 ignore next -- object schema nodes always carry `dict` */
  return Object.entries(node.dict ?? {}).map(([key, child]) => {
    const choices = constChoices(child)
    return { key, node: child, path: [...base, key], kind: kindOf(child, choices), choices }
  })
}

/** A schema key with a line-break opportunity before each camel-case word, so a long key wraps between words. */
function keyText(key: string): ReactNode {
  return key.split(/(?=[A-Z])/).map((part, index) => index === 0 ? part : <Fragment key={index}><wbr />{part}</Fragment>)
}

/** A text draft; text of nothing but whitespace is unset, as on the card's other text fields. */
function textDraft(text: string): string | undefined {
  return text.trim().length === 0 ? undefined : text
}

/** Props of {@link FieldSwitch}. */
interface FieldSwitchProps {
  /** The field's path inside `compat`. */
  path: readonly string[]
  /** Set one field of the drafted `compat` value. */
  write: (path: readonly string[], next: unknown) => void
  checked: boolean
  label: string
  disabled: boolean
  describedBy: string | undefined
}

/**
 * Render the switch of one boolean `compat` field.
 * @param props - the field's path, the draft writer, and the switch's state.
 * @returns the switch.
 */
function FieldSwitch({ path, write, checked, label, disabled, describedBy }: FieldSwitchProps): ReactNode {
  const onChange = useCallback((next: boolean): void => { write(path, next) }, [write, path])
  return <Switch checked={checked} label={label} disabled={disabled} describedBy={describedBy} onChange={onChange} />
}

/** A value as one line of text: scalars as written, anything else as JSON. */
function display(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
    ? String(value)
    : JSON.stringify(value)
}

/**
 * The first refused field of a drafted `compat` value: a number outside its
 * schema bounds, or any other stored field its schema rejects.
 * @param schema - settings schema validation.
 * @param node - the `compat` object schema.
 * @param value - the drafted value; undefined inherits.
 * @param t - section copy.
 * @returns the failure, with the field's path when one field causes it, or undefined when valid.
 */
export function compatFailure(
  schema: Pick<SettingsSchemaOperations, 'validate'>,
  node: SchemaNode,
  value: unknown,
  t: (key: ModelsKey) => string,
): SchemaFieldFailure | undefined {
  if (value === undefined) return undefined
  if (!isRecord(value)) {
    const message = schema.validate(node, value)
    return message === undefined ? undefined : { message }
  }
  const check = (owner: SchemaNode, base: readonly string[]): SchemaFieldFailure | undefined => {
    for (const field of fieldsOf(owner, base)) {
      const stored = fieldAt(value, field.path)
      if (stored === undefined) continue
      if (field.kind === 'fold' && isRecord(stored)) {
        const nested = check(field.node, field.path)
        if (nested !== undefined) return nested
        continue
      }
      const message = field.kind === 'number' ? numberFailure(field.node, stored, t) : schema.validate(field.node, stored)
      if (message !== undefined) return { message, path: field.path }
    }
    return undefined
  }
  return check(node, [])
}

/** Props of {@link CompatEditor}. */
export interface CompatEditorProps {
  /** The `compat` object schema. */
  node: SchemaNode
  /** Drafted value; undefined inherits every field. */
  value: unknown
  /** The value one field inherits when unset, or undefined when the adapter detects it. */
  inherited: (path: readonly string[]) => unknown
  /** Where the fold sits: the provider card's advanced settings or a model row's options. */
  placement: 'provider' | 'model'
  /** Failure from {@link compatFailure}. */
  failure: SchemaFieldFailure | undefined
  /** Id of the element showing the failure message. */
  failureId: string
  /** Count of the card's refused saves; a new one unfolds a failing fold. */
  attempt: number
  /** Text after each control's accessible name, such as a model row's position. */
  nameSuffix?: string
  /** Section copy. */
  t: (key: ModelsKey) => string
  /** Disable edits. */
  disabled: boolean
  /** Replace the drafted value; undefined removes `compat`. */
  onChange: (next: Record<string, unknown> | undefined) => void
}

/**
 * Render the compatibility fold.
 * @param props - drafted value, inherited values, and the draft writer.
 * @returns the fold.
 */
export function CompatEditor(props: CompatEditorProps): ReactNode {
  const { t, disabled, failure } = props
  const current = isRecord(props.value) ? props.value : {}
  // Raw text keeps partial input such as `1e` visible while it is typed.
  const [texts, setTexts] = useState<Record<string, string>>({})
  // The fold, and each nested fold, starts open only when the draft already sets something in it.
  const [open, setOpen] = useState(() => Object.keys(current).length > 0)
  const [openFolds] = useState(() => {
    const stored = (owner: SchemaNode, base: readonly string[]): string[] => fieldsOf(owner, base).flatMap(field =>
      field.kind === 'fold' && isRecord(fieldAt(current, field.path))
        ? [field.path.join('.'), ...stored(field.node, field.path)]
        : [])
    return new Set(stored(props.node, []))
  })
  const [attempt, setAttempt] = useState(props.attempt)
  if (attempt !== props.attempt) {
    setAttempt(props.attempt)
    if (failure !== undefined) setOpen(true)
  }
  const name = (path: readonly string[]): string =>
    props.nameSuffix === undefined ? path.join('.') : `${path.join('.')} ${props.nameSuffix}`
  const invalidAt = (path: readonly string[]): boolean => failure?.path?.join('.') === path.join('.')
  const { onChange } = props
  const write = useCallback((path: readonly string[], next: unknown): void => {
    const result = withField(current, path, next)
    onChange(Object.keys(result).length === 0 ? undefined : result)
  }, [current, onChange])
  const unset = (inherited: unknown): string =>
    inherited === undefined ? t('compatAutomatic') : t('inheritedValue').replace('{value}', () => display(inherited))
  const keyLabel = (field: Field): ReactNode =>
    <span className={`${styles['modelFieldLabel']} ${styles['compatKey']}`}>{keyText(field.key)}</span>

  const valueField = (field: Field): ReactNode => {
    const id = field.path.join('.')
    const stored = fieldAt(current, field.path)
    const inherited = props.inherited(field.path)
    const invalid = invalidAt(field.path)
    const described = invalid ? props.failureId : undefined
    const { choices } = field
    if (choices !== undefined) {
      // A stored value the schema does not offer stays selectable, and its refusal is shown.
      const options = stored === undefined || choices.includes(stored) ? choices : [...choices, stored]
      return (
        <label key={id} className={styles['modelField']}>
          {keyLabel(field)}
          <select
            className={`${styles['input']} ${styles['selectInput']}`}
            value={stored === undefined ? '' : String(options.indexOf(stored))}
            aria-label={name(field.path)}
            aria-invalid={invalid}
            aria-describedby={described}
            disabled={disabled}
            onChange={(event) => { write(field.path, event.target.value === '' ? undefined : options[Number(event.target.value)]) }}
          >
            <option value="">{unset(inherited)}</option>
            {options.map((choice, index) => <option key={display(choice)} value={String(index)}>{display(choice)}</option>)}
          </select>
        </label>
      )
    }
    const numeric = field.kind === 'number'
    const inputMode = field.node.meta.step === 1 ? 'numeric' : 'decimal'
    return (
      <label key={id} className={styles['modelField']}>
        {keyLabel(field)}
        <input
          className={styles['input']}
          type="text"
          inputMode={numeric ? inputMode : undefined}
          value={texts[id] ?? textOf(stored)}
          placeholder={inherited === undefined ? t('compatAutomatic') : display(inherited)}
          aria-label={name(field.path)}
          aria-invalid={invalid}
          aria-describedby={described}
          disabled={disabled}
          onChange={(event) => {
            const text = event.target.value
            const next = numeric ? numberDraft(text) : textDraft(text)
            setTexts(previous => ({ ...previous, [id]: next === undefined ? '' : text }))
            write(field.path, next)
          }}
        />
      </label>
    )
  }

  const switchField = (field: Field): ReactNode => {
    const stored = fieldAt(current, field.path)
    const inherited = props.inherited(field.path)
    const unsetKey = inherited === undefined ? 'compatAutomatic' : 'compatDefault'
    return (
      <div key={field.path.join('.')} className={styles['compatSwitch']}>
        <span className={styles['compatKey']}>{keyText(field.key)}</span>
        {stored === undefined
          ? <span className={styles['foldMeta']}>{t(unsetKey)}</span>
          : (
            <button
              type="button"
              className={styles['textAction']}
              aria-label={`${t('compatReset')} ${name(field.path)}`}
              disabled={disabled}
              onClick={() => { write(field.path, undefined) }}
            >
              {t('compatReset')}
            </button>
          )}
        <FieldSwitch
          path={field.path}
          write={write}
          checked={stored === undefined ? inherited === true : stored === true}
          label={name(field.path)}
          disabled={disabled}
          describedBy={invalidAt(field.path) ? props.failureId : undefined}
        />
      </div>
    )
  }

  const noteField = (field: Field): ReactNode => {
    const stored = fieldAt(current, field.path)
    return (
      <div key={field.path.join('.')} className={styles['modelField']}>
        {keyLabel(field)}
        {stored === undefined ? null : <code className={styles['compatValue']}>{display(stored)}</code>}
        <span className={styles['advancedHint']}>{t('compatReadOnly')}</span>
      </div>
    )
  }

  // Value fields share even columns, then the switches, then nested folds and read-only fields.
  const group = (owner: SchemaNode, base: readonly string[]): ReactNode => {
    const fields = fieldsOf(owner, base)
    const values = fields.filter(field => field.kind === 'number' || field.kind === 'text' || field.kind === 'choice')
    const switches = fields.filter(field => field.kind === 'switch')
    return (
      <>
        {values.length === 0 ? null : <div className={styles['compatFields']}>{values.map(valueField)}</div>}
        {switches.length === 0 ? null : <div className={styles['compatSwitches']}>{switches.map(switchField)}</div>}
        {fields.filter(field => field.kind === 'fold').map(field => (
          <details key={field.key} className={`${styles['retryFold']} ${styles['compatFold']}`} open={openFolds.has(field.path.join('.'))}>
            <summary className={styles['customizedSummary']}>{keyText(field.key)}</summary>
            <div className={styles['compatBody']}>{group(field.node, field.path)}</div>
          </details>
        ))}
        {fields.filter(field => field.kind === 'note').map(noteField)}
      </>
    )
  }

  return (
    <details
      className={props.placement === 'model' ? `${styles['retryFold']} ${styles['compatFold']}` : styles['compatFold']}
      open={open}
      onToggle={(event) => { setOpen(event.currentTarget.open) }}
    >
      <summary className={styles['customizedSummary']}>{t('compat')}</summary>
      <div className={styles['compatBody']}>
        <span className={styles['advancedHint']}>{t(props.placement === 'model' ? 'modelCompatHint' : 'compatHint')}</span>
        {group(props.node, [])}
        {failure === undefined ? null : <p id={props.failureId} className={styles['error']}>{failure.message}</p>}
      </div>
    </details>
  )
}
