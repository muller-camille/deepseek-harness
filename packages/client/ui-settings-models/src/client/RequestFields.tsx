/**
 * The request settings of a provider editor card, shown for each field the
 * profile schema declares: the default reasoning `reasoning`, offered from the
 * schema's constant levels, and the `timeoutMs` and `streamIdleTimeoutMs`
 * limits, in milliseconds like the retry delays beside them. The select's
 * first option and an empty input remove the user-layer value, so the
 * composition layer's value, then the schema default, applies again; each
 * control shows that value. Number inputs are checked against the field's
 * schema bounds.
 */

import { useState } from 'react'
import type { ReactNode } from 'react'
import type { ModelsKey } from './locales.ts'
import type { SettingsSchemaOperations } from './schema-operations.ts'
import { constChoices, numberDraft, numberFailure, textOf } from './schema-fields.ts'
import type { SchemaNode } from './schema-fields.ts'
import styles from './ModelsSection.module.css'

/** Profile field of the default reasoning level. */
const REASONING = 'reasoning'

/** Profile timeout fields in display order, each with its label. */
const TIMEOUTS = [['timeoutMs', 'requestTimeout'], ['streamIdleTimeoutMs', 'streamIdleTimeout']] as const

/** Profile field name of a timeout. */
type TimeoutKey = (typeof TIMEOUTS)[number][0]

/** One declared timeout field. */
interface TimeoutField {
  /** Profile field name. */
  key: TimeoutKey
  /** Label copy. */
  label: ModelsKey
  /** The field's number schema. */
  node: SchemaNode
}

/** The request fields one profile schema declares. */
export interface RequestFieldNodes {
  /** Levels of `reasoning` in schema order, when the schema declares it as constant levels. */
  levels?: readonly string[]
  /** Declared number timeout fields, in display order. */
  timeouts: readonly TimeoutField[]
}

/**
 * Read the request fields a profile schema declares; a field of another type is left out.
 * @param schema - settings schema operations.
 * @param profile - the profile's object schema.
 * @returns the declared fields.
 */
export function requestFieldNodes(schema: SettingsSchemaOperations, profile: SchemaNode): RequestFieldNodes {
  const reasoning = schema.nodeAtPath(profile, [REASONING])
  const levels = reasoning === undefined ? undefined : constChoices(reasoning)
  return {
    ...levels === undefined ? {} : { levels: levels.filter(level => typeof level === 'string') },
    timeouts: TIMEOUTS.flatMap(([key, label]) => {
      const node = schema.nodeAtPath(profile, [key])
      return node?.type === 'number' ? [{ key, label, node }] : []
    }),
  }
}

/** A refused drafted timeout: the message and the field. */
export interface RequestFieldFailure {
  message: string
  key: TimeoutKey
}

/**
 * The first drafted timeout that breaks its schema bounds.
 * @param nodes - the declared request fields.
 * @param draft - the drafted profile.
 * @param t - section copy.
 * @returns the failure, or undefined when every value fits.
 */
export function requestFieldsFailure(
  nodes: RequestFieldNodes,
  draft: Record<string, unknown>,
  t: (key: ModelsKey) => string,
): RequestFieldFailure | undefined {
  for (const { key, node } of nodes.timeouts) {
    const value = draft[key]
    const message = value === undefined ? undefined : numberFailure(node, value, t)
    if (message !== undefined) return { message, key }
  }
  return undefined
}

/** Props of {@link RequestFields}. */
export interface RequestFieldsProps {
  /** The declared request fields. */
  nodes: RequestFieldNodes
  /** Reasoning levels offered, already narrowed to the route's protocol. */
  levels: readonly string[]
  /** The drafted profile. */
  draft: Record<string, unknown>
  /** Composition-layer value of one profile field. */
  inherited: (key: string) => unknown
  /** Failure from {@link requestFieldsFailure}. */
  failure: RequestFieldFailure | undefined
  /** Id prefix of this card's request controls. */
  idPrefix: string
  /** Section copy. */
  t: (key: ModelsKey) => string
  /** Disable edits. */
  disabled: boolean
  /** Set one profile field; undefined removes the user-layer value. */
  onChange: (key: string, value: unknown) => void
}

/**
 * Render the declared request fields.
 * @param props - drafted profile, inherited values, and the field writer.
 * @returns the reasoning select and the timeout pair, each when declared.
 */
export function RequestFields(props: RequestFieldsProps): ReactNode {
  const { nodes, draft, t, disabled, failure } = props
  // Raw text keeps partial input such as `1e` visible while it is typed.
  const [texts, setTexts] = useState<Record<string, string>>({})
  const failureId = `${props.idPrefix}-request-failure`
  const hintId = `${props.idPrefix}-reasoning-hint`
  const stored = draft[REASONING]
  const inheritedLevel = props.inherited(REASONING)
  // A stored level the offer leaves out, such as one the protocol narrows away, stays selectable.
  const levels = typeof stored === 'string' && !props.levels.includes(stored) ? [...props.levels, stored] : props.levels
  const selectedLevel = typeof stored === 'string' ? stored : ''
  const unsetLevel = typeof inheritedLevel === 'string'
    ? t('inheritedValue').replace('{value}', () => inheritedLevel)
    : t('requestReasoningUnset')
  const failureNote = failure === undefined ? null : <p id={failureId} className={styles['error']}>{failure.message}</p>
  return (
    <>
      {nodes.levels === undefined
        ? null
        : (
          <div className={styles['field']}>
            <span className={styles['fieldLabel']}>{t('requestReasoning')}</span>
            <select
              className={`${styles['input']} ${styles['selectInput']}`}
              value={selectedLevel}
              aria-label={t('requestReasoning')}
              aria-describedby={hintId}
              disabled={disabled}
              onChange={(event) => { props.onChange(REASONING, event.target.value === '' ? undefined : event.target.value) }}
            >
              <option value="">{unsetLevel}</option>
              {levels.map(level => <option key={level} value={level}>{level}</option>)}
            </select>
            <span id={hintId} className={styles['advancedHint']}>{t('requestReasoningHint')}</span>
          </div>
        )}
      {nodes.timeouts.length === 0
        ? null
        : (
          <div className={styles['field']}>
            <div className={styles['fieldPair']}>
              {nodes.timeouts.map(({ key, label, node }) => {
                const invalid = failure?.key === key
                const fallback = textOf(props.inherited(key) ?? node.meta.default)
                return (
                  <div key={key} className={styles['field']}>
                    <span className={styles['fieldLabel']}>{t(label)}</span>
                    <input
                      className={styles['input']}
                      type="text"
                      inputMode={node.meta.step === 1 ? 'numeric' : 'decimal'}
                      value={texts[key] ?? textOf(draft[key])}
                      placeholder={fallback.length === 0 ? t('requestTimeoutDefault') : fallback}
                      aria-label={t(label)}
                      aria-invalid={invalid}
                      aria-describedby={invalid ? failureId : undefined}
                      disabled={disabled}
                      onChange={(event) => {
                        const value = numberDraft(event.target.value)
                        setTexts(previous => ({ ...previous, [key]: value === undefined ? '' : event.target.value }))
                        props.onChange(key, value)
                      }}
                    />
                  </div>
                )
              })}
            </div>
            {failureNote}
          </div>
        )}
    </>
  )
}
