// @vitest-environment jsdom
/** The schema-driven compatibility fold: one control per field type, read-only fallback, inherited values, writes, and refusals. */
import { useState } from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import Schema from '@deepseek-ai/schemastery'
import { CompatEditor, compatFailure } from '../src/client/CompatEditor.tsx'
import type { CompatEditorProps } from '../src/client/CompatEditor.tsx'
import { en } from '../src/client/locales.ts'
import { settingsSchema } from './settings-schema.client.ts'

afterEach(cleanup)

const t = (key: keyof typeof en): string => en[key]

/** A compat-like object with one field of every type the editor distinguishes, serialized as a namespace publishes it. */
const Generic = settingsSchema.rehydrate(JSON.parse(JSON.stringify(Schema.object({
  label: Schema.string(),
  ratio: Schema.number().min(0).max(1),
  priority: Schema.number().step(1),
  format: Schema.union(['max_completion_tokens', 'max_tokens']),
  single: Schema.const('only'),
  none: Schema.union([]),
  developerRole: Schema.boolean(),
  store: Schema.boolean(),
  nested: Schema.object({ depth: Schema.number().step(1), deep: Schema.object({ on: Schema.boolean() }) }),
  kwargs: Schema.dict(Schema.union([Schema.string(), Schema.number(), Schema.boolean()])),
  mixed: Schema.union([Schema.string(), Schema.number()]),
}).toJSON())))

/** Render the controlled fold over local state, reporting every write and recomputing its failure. */
function renderFold(initial: unknown, options: Partial<Pick<CompatEditorProps, 'inherited' | 'placement' | 'nameSuffix' | 'disabled' | 'attempt'>> = {}) {
  const writes: unknown[] = []
  let refuse: () => void = () => {}
  function Harness() {
    const [value, setValue] = useState<unknown>(initial)
    const [attempt, setAttempt] = useState(options.attempt ?? 0)
    refuse = () => { setAttempt(current => current + 1) }
    return (
      <CompatEditor
        node={Generic} value={value} inherited={options.inherited ?? (() => undefined)}
        placement={options.placement ?? 'provider'} failure={compatFailure(settingsSchema, Generic, value, t)}
        failureId="compat-failure" attempt={attempt} t={t} disabled={options.disabled ?? false}
        {...options.nameSuffix === undefined ? {} : { nameSuffix: options.nameSuffix }}
        onChange={(next) => { writes.push(next); setValue(next) }}
      />
    )
  }
  render(<Harness />)
  return { writes, last: () => writes.at(-1), refuse: () => { act(() => { refuse() }) } }
}

const fold = () => screen.getByText(en.compat).closest('details') as HTMLDetailsElement
const field = (name: string) => screen.getByLabelText<HTMLInputElement & HTMLSelectElement>(name)
const switchOf = (name: string) => screen.getByRole<HTMLButtonElement>('switch', { name })
const reset = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name: `${en.compatReset} ${name}` })
const optionsOf = (name: string) => [...field(name).options].map(option => option.textContent)
const failureText = () => document.getElementById('compat-failure')?.textContent

describe('CompatEditor', () => {
  it('renders every field by its schema type, with dicts and mixed unions read-only', () => {
    renderFold(undefined)
    expect(fold().open).toBe(false)
    expect(screen.getByText(en.compatHint)).toBeTruthy()
    // Inputs and selects, in schema order.
    expect(field('label').type).toBe('text')
    expect(field('label').placeholder).toBe(en.compatAutomatic)
    expect(field('ratio').inputMode).toBe('decimal')
    expect(field('priority').inputMode).toBe('numeric')
    expect(optionsOf('format')).toEqual([en.compatAutomatic, 'max_completion_tokens', 'max_tokens'])
    expect(optionsOf('single')).toEqual([en.compatAutomatic, 'only'])
    expect(optionsOf('none')).toEqual([en.compatAutomatic])
    // Switches show the automatic state until set, the nested one included.
    expect(switchOf('developerRole').getAttribute('aria-checked')).toBe('false')
    expect(screen.getAllByText(en.compatAutomatic, { selector: 'span' })).toHaveLength(3)
    expect(screen.queryByRole('button', { name: `${en.compatReset} developerRole` })).toBeNull()
    // A nested object is a fold of its own, holding only the fields it declares.
    expect(field('nested.depth').inputMode).toBe('numeric')
    expect(switchOf('nested.deep.on')).toBeTruthy()
    expect(screen.getByText('nested').closest('details')?.open).toBe(false)
    // Fields no control fits are named with a pointer to the configuration file.
    expect(screen.getByText('kwargs')).toBeTruthy()
    expect(screen.getByText('mixed')).toBeTruthy()
    expect(screen.getAllByText(en.compatReadOnly)).toHaveLength(2)
  })

  it('opens on stored values and shows each, keeping read-only values visible', () => {
    renderFold({
      label: 'x', priority: 2, format: 'max_tokens', developerRole: false,
      nested: { deep: { on: true } }, kwargs: { enable_thinking: true },
    })
    expect(fold().open).toBe(true)
    expect(screen.getByText('nested').closest('details')?.open).toBe(true)
    expect(screen.getByText('deep').closest('details')?.open).toBe(true)
    expect(field('label').value).toBe('x')
    expect(field('priority').value).toBe('2')
    expect(field('format').selectedOptions[0]?.textContent).toBe('max_tokens')
    expect(switchOf('developerRole').getAttribute('aria-checked')).toBe('false')
    expect(reset('developerRole')).toBeTruthy()
    expect(switchOf('nested.deep.on').getAttribute('aria-checked')).toBe('true')
    expect(screen.getByText('{"enable_thinking":true}').tagName).toBe('CODE')
    expect(failureText()).toBeUndefined()
  })

  it('shows inherited values where the draft sets nothing', () => {
    const inherited: Record<string, unknown> = { format: 'max_tokens', developerRole: true, priority: 3, label: 'base' }
    renderFold(undefined, { inherited: path => inherited[path.join('.')] })
    expect(field('format').selectedOptions[0]?.textContent).toBe(en.inheritedValue.replace('{value}', 'max_tokens'))
    expect(switchOf('developerRole').getAttribute('aria-checked')).toBe('true')
    expect(screen.getAllByText(en.compatDefault)).toHaveLength(1)
    expect(field('priority').placeholder).toBe('3')
    expect(field('label').placeholder).toBe('base')
  })

  it('writes and removes each field, dropping the value once it is empty', () => {
    const { writes, last } = renderFold(undefined)
    fireEvent.click(switchOf('developerRole'))
    expect(last()).toEqual({ developerRole: true })
    fireEvent.click(switchOf('developerRole'))
    expect(last()).toEqual({ developerRole: false })
    fireEvent.change(field('format'), { target: { value: '1' } })
    fireEvent.change(field('single'), { target: { value: '0' } })
    fireEvent.change(field('priority'), { target: { value: '7' } })
    fireEvent.change(field('ratio'), { target: { value: '0.5' } })
    fireEvent.change(field('label'), { target: { value: 'gateway' } })
    fireEvent.change(field('nested.depth'), { target: { value: '1' } })
    expect(last()).toEqual({
      developerRole: false, format: 'max_tokens', single: 'only', priority: 7, ratio: 0.5, label: 'gateway', nested: { depth: 1 },
    })
    fireEvent.click(reset('developerRole'))
    fireEvent.change(field('format'), { target: { value: '' } })
    fireEvent.change(field('single'), { target: { value: '' } })
    fireEvent.change(field('priority'), { target: { value: '' } })
    fireEvent.change(field('ratio'), { target: { value: ' ' } })
    // Whitespace alone unsets a text field.
    fireEvent.change(field('label'), { target: { value: '  ' } })
    expect(field('label').value).toBe('')
    fireEvent.change(field('nested.depth'), { target: { value: '' } })
    expect(last()).toBeUndefined()
    expect(writes).toHaveLength(15)
  })

  it('keeps partial number text, refuses it, and unfolds on the next refused save', () => {
    const { refuse } = renderFold(undefined)
    fireEvent.change(field('priority'), { target: { value: '1e' } })
    expect(field('priority').value).toBe('1e')
    expect(failureText()).toBe(en.valueNumber)
    expect(field('priority').getAttribute('aria-invalid')).toBe('true')
    expect(field('priority').getAttribute('aria-describedby')).toBe('compat-failure')
    expect(field('ratio').getAttribute('aria-invalid')).toBe('false')
    expect(fold().open).toBe(false)
    refuse()
    expect(fold().open).toBe(true)
    fireEvent.change(field('priority'), { target: { value: '1.5' } })
    expect(failureText()).toBe(en.valueInteger)
    fireEvent.change(field('priority'), { target: { value: '2' } })
    expect(failureText()).toBeUndefined()
  })

  it('stays folded when a refused save finds nothing wrong here, and follows the reader\'s own toggles', () => {
    const { refuse } = renderFold(undefined)
    refuse()
    expect(fold().open).toBe(false)
    fold().open = true
    fireEvent(fold(), new Event('toggle'))
    expect(fold().open).toBe(true)
  })

  it('keeps a stored value no control offers selectable and names the refusal', () => {
    renderFold({ format: 'max_output_tokens', developerRole: 'yes' })
    expect(optionsOf('format')).toEqual([en.compatAutomatic, 'max_completion_tokens', 'max_tokens', 'max_output_tokens'])
    expect(field('format').selectedOptions[0]?.textContent).toBe('max_output_tokens')
    expect(field('format').getAttribute('aria-invalid')).toBe('true')
    expect(failureText()).toBeTruthy()
  })

  it('names a refused switch and a refused nested value', () => {
    const { last } = renderFold({ developerRole: 'yes' })
    expect(switchOf('developerRole').getAttribute('aria-describedby')).toBe('compat-failure')
    expect(switchOf('developerRole').getAttribute('aria-checked')).toBe('false')
    fireEvent.click(reset('developerRole'))
    expect(last()).toBeUndefined()
    cleanup()
    renderFold({ nested: { depth: 0.5 } })
    expect(failureText()).toBe(en.valueInteger)
    expect(field('nested.depth').getAttribute('aria-invalid')).toBe('true')
  })

  it('suffixes accessible names in a model row and uses the model hint', () => {
    renderFold(undefined, { placement: 'model', nameSuffix: '2' })
    expect(screen.getByText(en.modelCompatHint)).toBeTruthy()
    expect(fold().className).toMatch(/retryFold/)
    expect(switchOf('developerRole 2')).toBeTruthy()
    expect(field('format 2')).toBeTruthy()
  })

  it('disables every control while the card cannot be edited', () => {
    renderFold({ developerRole: true }, { disabled: true })
    expect(switchOf('developerRole').disabled).toBe(true)
    expect(reset('developerRole').disabled).toBe(true)
    expect(field('label').disabled).toBe(true)
    expect(field('format').disabled).toBe(true)
  })
})

describe('compatFailure', () => {
  it('accepts an absent, empty, or valid value', () => {
    expect(compatFailure(settingsSchema, Generic, undefined, t)).toBeUndefined()
    expect(compatFailure(settingsSchema, Generic, null, t)).toBeUndefined()
    expect(compatFailure(settingsSchema, Generic, { format: 'max_tokens', nested: { depth: 1 } }, t)).toBeUndefined()
  })

  it('refuses a value that is not an object without naming a field', () => {
    const failure = compatFailure(settingsSchema, Generic, 'strict', t)
    expect(failure?.message).toBeTruthy()
    expect(failure?.path).toBeUndefined()
  })

  it('names the first refused field, including a nested object stored as another type', () => {
    expect(compatFailure(settingsSchema, Generic, { ratio: 2 }, t)).toEqual({ message: en.valueMax.replace('{max}', '1'), path: ['ratio'] })
    expect(compatFailure(settingsSchema, Generic, { nested: 'deep' }, t)?.path).toEqual(['nested'])
    expect(compatFailure(settingsSchema, Generic, { kwargs: { a: [] } }, t)?.path).toEqual(['kwargs'])
  })
})
