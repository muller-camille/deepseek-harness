/**
 * Reads and checks shared by the editor fields built from the schema a
 * settings namespace publishes: number bounds, constant choices, and nested
 * draft edits.
 */

import type { SettingsSchemaOperations } from './schema-operations.ts'
import type { ModelsKey } from './locales.ts'

/** One live schema node of a namespace's settings form. */
export type SchemaNode = NonNullable<ReturnType<SettingsSchemaOperations['nodeAtPath']>>

/** A refused draft value: the message and, when one field causes it, that field's path. */
export interface SchemaFieldFailure {
  message: string
  path?: readonly string[]
}

/** Plain decimal text; prefixed forms such as `0x10` stay invalid text. */
const DECIMAL = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/iu

/**
 * Whether a value is a plain object.
 * @param value - any draft value.
 * @returns whether it is a non-null, non-array object.
 */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Read a nested field of a plain object.
 * @param value - the object to read.
 * @param path - field path.
 * @returns the field's value, or undefined when a step is not a plain object.
 */
export function fieldAt(value: unknown, path: readonly string[]): unknown {
  return path.reduce<unknown>((node, key) => isRecord(node) ? node[key] : undefined, value)
}

/**
 * The input text of a stored scalar.
 * @param value - stored value.
 * @returns the number or string as text; any other value is empty.
 */
export function textOf(value: unknown): string {
  return typeof value === 'number' || typeof value === 'string' ? String(value) : ''
}

/**
 * The draft value of typed number text. Text that is not plain decimal stays
 * text, so the field's check refuses it instead of the write.
 * @param text - the input's text.
 * @returns the number, the trimmed text, or undefined when the field is empty.
 */
export function numberDraft(text: string): number | string | undefined {
  const trimmed = text.trim()
  if (trimmed.length === 0) return undefined
  return DECIMAL.test(trimmed) ? Number(trimmed) : trimmed
}

/**
 * The first bound of a number field's schema that `value` breaks, as copy.
 * @param node - the field's number schema.
 * @param value - the drafted value.
 * @param t - section copy.
 * @returns the message, or undefined when the value fits every bound.
 */
export function numberFailure(node: SchemaNode, value: unknown, t: (key: ModelsKey) => string): string | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return t('valueNumber')
  const { min, max, step } = node.meta
  if (step === 1 && !Number.isInteger(value)) return t('valueInteger')
  // `Number.MIN_VALUE` is the schema idiom for a positive bound.
  if (min === Number.MIN_VALUE && value <= 0) return t('valuePositive')
  if (typeof min === 'number' && value < min) return t('valueMin').replace('{min}', () => String(min))
  if (typeof max === 'number' && value > max) return t('valueMax').replace('{max}', () => String(max))
  return undefined
}

/**
 * The constants a field may hold when its schema is a union of constants or a
 * single constant.
 * @param node - the field's schema.
 * @returns the constants in schema order, or undefined when the field takes other values.
 */
export function constChoices(node: SchemaNode): readonly unknown[] | undefined {
  if (node.type === 'const') {
    const value: unknown = node.value
    return [value]
  }
  const list = node.list
  if (node.type !== 'union' || list === undefined) return undefined
  if (!list.every(branch => branch.type === 'const')) return undefined
  return list.map((branch): unknown => branch.value)
}

/**
 * Set or remove one nested field of a plain object, dropping emptied parents.
 * @param value - the object to copy.
 * @param path - non-empty field path.
 * @param next - replacement value; undefined removes the field.
 * @returns the copied object.
 */
export function withField(value: Record<string, unknown>, path: readonly string[], next: unknown): Record<string, unknown> {
  const [key, ...rest] = path
  /* v8 ignore next -- paths come from schema fields and are never empty */
  if (key === undefined) return value
  const result = { ...value }
  const prior = result[key]
  const parent = isRecord(prior) ? prior : {}
  const replaced = rest.length === 0 ? next : withField(parent, rest, next)
  if (replaced === undefined || (isRecord(replaced) && Object.keys(replaced).length === 0)) Reflect.deleteProperty(result, key)
  else result[key] = replaced
  return result
}
