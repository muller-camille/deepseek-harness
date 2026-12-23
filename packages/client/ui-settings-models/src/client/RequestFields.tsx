/**
 * The request settings of a provider editor card, shown for each field the
 * profile schema declares: the default reasoning `reasoning`, offered from the
 * schema's constant levels, the `timeoutMs` and `streamIdleTimeoutMs`
 * limits, in milliseconds like the retry delays beside them, and the
 * `requestImageMediaTypes` formats the provider's server decodes, one checkbox
 * per constant format of the list's item schema. The select's first option,
 * an empty input, and unchecking every format remove the user-layer value, so
 * the composition layer's value, then the schema default, applies again; each
 * control shows that value. An empty format list, the schema default, sends
 * every format. Number inputs are checked against the field's schema bounds,
 * and a non-empty format list must include `image/png` or `image/webp`, as
 * the Host requires.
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

/** Profile field of the image formats the provider's server decodes. */
const IMAGE_FORMATS = 'requestImageMediaTypes'

/** Formats that keep a transparent image's alpha; a non-empty format list must name one, as the Host requires. */
const ALPHA_FORMATS: readonly string[] = ['image/png', 'image/webp']

/** Format names that are not the media subtype in capitals. */
const FORMAT_NAMES: ReadonlyMap<string, string> = new Map([['image/webp', 'WebP']])

/** The name a format checkbox shows: the media subtype in capitals, such as PNG for `image/png`. */
function formatName(mediaType: string): string {
  return FORMAT_NAMES.get(mediaType) ?? mediaType.slice(mediaType.indexOf('/') + 1).toUpperCase()
}

/** A stored list value, or undefined for any other value. */
function listOf(value: unknown): readonly unknown[] | undefined {
  return Array.isArray(value) ? value : undefined
}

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
  /** Formats of `requestImageMediaTypes` in schema order, when the schema declares it as a list of constant formats. */
  imageFormats?: readonly string[]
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
  const formatList = schema.nodeAtPath(profile, [IMAGE_FORMATS])
  const formatItem = formatList?.type === 'array' ? formatList.inner : undefined
  const formats = formatItem === undefined ? undefined : constChoices(formatItem)
  return {
    ...levels === undefined ? {} : { levels: levels.filter(level => typeof level === 'string') },
    timeouts: TIMEOUTS.flatMap(([key, label]) => {
      const node = schema.nodeAtPath(profile, [key])
      return node?.type === 'number' ? [{ key, label, node }] : []
    }),
    ...formats === undefined ? {} : { imageFormats: formats.filter(format => typeof format === 'string') },
  }
}

/** A refused drafted request field: the message and the field. */
export interface RequestFieldFailure {
  message: string
  key: TimeoutKey | typeof IMAGE_FORMATS
}

/**
 * The first drafted request field the adapter refuses: a timeout that breaks
 * its schema bounds, then a non-empty format selection without `image/png` or
 * `image/webp`.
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
  const formats = listOf(draft[IMAGE_FORMATS])
  if (nodes.imageFormats !== undefined && formats !== undefined && formats.length > 0
    && !ALPHA_FORMATS.some(format => formats.includes(format))) {
    return { message: t('requestImageFormatsAlpha'), key: IMAGE_FORMATS }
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
 * @returns the reasoning select, the timeout pair, and the format checkboxes, each when declared.
 */
export function RequestFields(props: RequestFieldsProps): ReactNode {
  const { nodes, draft, t, disabled, failure } = props
  // Raw text keeps partial input such as `1e` visible while it is typed.
  const [texts, setTexts] = useState<Record<string, string>>({})
  const failureId = `${props.idPrefix}-request-failure`
  const hintId = `${props.idPrefix}-reasoning-hint`
  const formatsHintId = `${props.idPrefix}-image-formats-hint`
  const stored = draft[REASONING]
  const inheritedLevel = props.inherited(REASONING)
  // A stored level the offer leaves out, such as one the protocol narrows away, stays selectable.
  const levels = typeof stored === 'string' && !props.levels.includes(stored) ? [...props.levels, stored] : props.levels
  const selectedLevel = typeof stored === 'string' ? stored : ''
  const unsetLevel = typeof inheritedLevel === 'string'
    ? t('inheritedValue').replace('{value}', () => inheritedLevel)
    : t('requestReasoningUnset')
  const failureNote = failure === undefined ? null : <p id={failureId} className={styles['error']}>{failure.message}</p>
  const imageFormats = nodes.imageFormats
  const formatsInvalid = failure?.key === IMAGE_FORMATS
  // The failure note sits under the field it names.
  const timeoutsNote = formatsInvalid ? null : failureNote
  const formatsNote = formatsInvalid ? failureNote : null
  const selectedFormats = listOf(draft[IMAGE_FORMATS]) ?? listOf(props.inherited(IMAGE_FORMATS)) ?? []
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
            {timeoutsNote}
          </div>
        )}
      {imageFormats === undefined
        ? null
        : (
          <fieldset className={`${styles['field']} ${styles['modelInputTypes']}`} aria-describedby={formatsHintId}>
            <legend className={styles['fieldLabel']}>{t('requestImageFormats')}</legend>
            <div className={styles['modelInputChoices']}>
              {imageFormats.map(format => (
                <label key={format} className={styles['formatChoice']}>
                  <input
                    type="checkbox"
                    checked={selectedFormats.includes(format)}
                    aria-invalid={formatsInvalid}
                    aria-describedby={formatsInvalid ? failureId : undefined}
                    disabled={disabled}
                    onChange={(event) => {
                      const { checked } = event.target
                      const next = imageFormats.filter(choice => choice === format ? checked : selectedFormats.includes(choice))
                      // No checked format removes the user-layer value.
                      props.onChange(IMAGE_FORMATS, next.length === 0 ? undefined : next)
                    }}
                  />
                  <span>{formatName(format)}</span>
                </label>
              ))}
            </div>
            <p id={formatsHintId} className={styles['advancedHint']}>{t('requestImageFormatsHint')}</p>
            {formatsNote}
          </fieldset>
        )}
    </>
  )
}
