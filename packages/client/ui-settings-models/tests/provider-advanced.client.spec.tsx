// @vitest-environment jsdom
/** Request fields and compatibility folds of the provider editor card and its model rows. */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import Schema from '@deepseek-ai/schemastery'
import type { SettingsNamespaceView } from '@deepseek-ai/dsh-api-remotes/client'
import type { JsonValue } from '@deepseek-ai/dsh-util-values'
import { ProviderEditor } from '../src/client/ProviderEditor.tsx'
import type { ModelsOperations } from '../src/client/operations.ts'
import { en } from '../src/client/locales.ts'
import { settingsSchema } from './settings-schema.client.ts'

afterEach(cleanup)

const LEVELS = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']

/** The parts of llm-pi-ai's `compatProfile` this card's behavior depends on. */
const Compat = Schema.object({
  supportsStore: Schema.boolean(),
  supportsDeveloperRole: Schema.boolean(),
  maxTokensField: Schema.union(['max_completion_tokens', 'max_tokens']),
  thinkingFormat: Schema.union(['openai', 'deepseek', 'qwen']),
  chatTemplateKwargs: Schema.dict(Schema.union([Schema.string(), Schema.number(), Schema.boolean(), Schema.const(null)])),
  vllmPriority: Schema.number().step(1),
})

/** The llm-pi-ai profile fields this card edits, as the host serializes them. */
const Profile = Schema.object({
  apiKeyEnv: Schema.string().role('credential-ref'),
  displayName: Schema.string(),
  api: Schema.union(['openai-completions', 'google-generative-ai']),
  baseURL: Schema.string(),
  models: Schema.array(Schema.object({
    id: Schema.string().required(),
    name: Schema.string(),
    contextWindow: Schema.number().step(1).min(1),
    input: Schema.array(Schema.union(['text', 'image'])),
    reasoningEfforts: Schema.union([
      Schema.const(false),
      Schema.dict(Schema.union([Schema.string(), Schema.const(null)]), Schema.union(LEVELS)),
    ]),
    compat: Compat,
  })),
  compat: Compat,
  reasoning: Schema.union(LEVELS),
  timeoutMs: Schema.natural(),
  streamIdleTimeoutMs: Schema.number().min(Number.MIN_VALUE).max(2_147_483_647).default(300_000),
  requestImageMediaTypes: Schema.array(Schema.union(['image/png', 'image/jpeg', 'image/webp', 'image/gif'])),
})

const json = (schema: Schema): JsonValue => JSON.parse(JSON.stringify(schema.toJSON())) as JsonValue

/** The provider row of the deployment this card was built for, with its host name replaced. */
const XEON = {
  displayName: 'Mon Xeon Local',
  apiKeyEnv: 'XEON_API_KEY',
  api: 'openai-completions',
  baseURL: 'http://gateway.test:8080/v1',
  timeoutMs: 3_600_000,
  streamIdleTimeoutMs: 3_600_000,
  reasoning: 'high',
  compat: { supportsDeveloperRole: false, maxTokensField: 'max_tokens' },
  models: [{
    id: 'local-flash',
    name: 'Local flash',
    contextWindow: 1_048_576,
    input: ['text', 'image'],
    reasoningEfforts: { off: null, high: 'high', max: 'max' },
    compat: { thinkingFormat: 'deepseek' },
  }],
}

function piAiNamespace(user: JsonValue | undefined, base?: JsonValue): SettingsNamespaceView {
  const providers = (layer: JsonValue | undefined): JsonValue => layer === undefined ? {} : { xeon: layer }
  return {
    ns: 'llm-pi-ai',
    schema: json(Schema.object({ providers: Schema.dict(Profile) })),
    value: { providers: providers(user ?? base) },
    base: { providers: providers(base) },
    user: { providers: providers(user) },
    autoGenerate: true, applies: 'live', secrets: [], revision: 3,
  }
}

/** Render the card for the `xeon` route and unfold its advanced settings. */
function setup(namespace: SettingsNamespaceView, options: { credentialOnly?: boolean } = {}) {
  const writeSettings = vi.fn<ModelsOperations['writeSettings']>(() => Promise.resolve({ kind: 'written', view: namespace }))
  const operations: ModelsOperations = {
    storeCredential: vi.fn(() => Promise.resolve(undefined)),
    removeCredential: vi.fn(() => Promise.resolve(undefined)),
    writeSettings,
    discoverModels: vi.fn<ModelsOperations['discoverModels']>(() => Promise.resolve({ kind: 'found', models: [] })),
  }
  const onClose = vi.fn()
  render(<ProviderEditor provider="xeon" displayName="Xeon" declared namespace={namespace} schema={settingsSchema}
    settingsPath={['providers', 'xeon']} operations={operations} t={key => en[key]} readOnly={false} onClose={onClose}
    {...options.credentialOnly === true ? { credentialOnly: true } : {}} />)
  if (options.credentialOnly !== true) fireEvent.click(screen.getByRole('button', { name: en.customized }))
  return { writeSettings, onClose }
}

const apply = () => screen.getByText<HTMLButtonElement>(en.apply)
const reasoning = () => screen.getByRole<HTMLSelectElement>('combobox', { name: en.requestReasoning })
const input = (name: string) => screen.getByLabelText<HTMLInputElement>(name)
const providerFold = () => screen.getAllByText(en.compat)[0]?.closest('details') as HTMLDetailsElement
const opsOf = (writeSettings: ReturnType<typeof setup>['writeSettings']) => writeSettings.mock.calls[0]?.[1]
const PATH = ['providers', 'xeon']
const settled = () => act(() => new Promise<void>((resolve) => { setTimeout(resolve, 0) }))
const formatGroup = () => screen.getByRole('group', { name: en.requestImageFormats })
const format = (name: string) => within(formatGroup()).getByRole<HTMLInputElement>('checkbox', { name })
const formatBoxes = () => within(formatGroup()).getAllByRole<HTMLInputElement>('checkbox')
const checkedFormats = () => formatBoxes().filter(box => box.checked).map(box => box.labels?.[0]?.textContent)

describe('provider request fields', () => {
  it('shows the stored profile and writes edits as path operations', async () => {
    const { writeSettings, onClose } = setup(piAiNamespace(XEON))
    expect(reasoning().value).toBe('high')
    expect([...reasoning().options].map(option => option.textContent)).toEqual([en.requestReasoningUnset, ...LEVELS])
    expect(reasoning().getAttribute('aria-describedby')).toBe('xeon-reasoning-hint')
    expect(input(en.requestTimeout).value).toBe('3600000')
    expect(input(en.requestTimeout).inputMode).toBe('numeric')
    expect(input(en.streamIdleTimeout).value).toBe('3600000')
    expect(input(en.streamIdleTimeout).inputMode).toBe('decimal')

    fireEvent.change(input(en.requestTimeout), { target: { value: '7200000' } })
    fireEvent.change(input(en.streamIdleTimeout), { target: { value: '' } })
    expect(input(en.streamIdleTimeout).placeholder).toBe('300000')
    fireEvent.change(reasoning(), { target: { value: '' } })
    fireEvent.click(apply())

    await waitFor(() => { expect(onClose).toHaveBeenCalledWith(true) })
    expect(opsOf(writeSettings)).toEqual([
      { op: 'set', path: [...PATH, 'timeoutMs'], value: 7_200_000 },
      { op: 'unset', path: [...PATH, 'streamIdleTimeoutMs'] },
      { op: 'unset', path: [...PATH, 'reasoning'] },
    ])
  })

  it('sets each field on a route that inherits them, showing what applies meanwhile', async () => {
    const { writeSettings, onClose } = setup(piAiNamespace({ api: 'openai-completions' }))
    expect(reasoning().value).toBe('')
    expect(input(en.requestTimeout).placeholder).toBe(en.requestTimeoutDefault)
    expect(input(en.streamIdleTimeout).placeholder).toBe('300000')
    fireEvent.change(reasoning(), { target: { value: 'max' } })
    fireEvent.change(input(en.requestTimeout), { target: { value: '600000' } })
    fireEvent.change(input(en.streamIdleTimeout), { target: { value: '1.5e6' } })
    fireEvent.click(apply())
    await waitFor(() => { expect(onClose).toHaveBeenCalledWith(true) })
    expect(opsOf(writeSettings)).toEqual([
      { op: 'set', path: [...PATH, 'reasoning'], value: 'max' },
      { op: 'set', path: [...PATH, 'timeoutMs'], value: 600_000 },
      { op: 'set', path: [...PATH, 'streamIdleTimeoutMs'], value: 1_500_000 },
    ])
  })

  it('names the composition layer\'s values as the inherited ones', () => {
    setup(piAiNamespace(undefined, { api: 'openai-completions', reasoning: 'low', timeoutMs: 1000, streamIdleTimeoutMs: 2000 }))
    expect(reasoning().selectedOptions[0]?.textContent).toBe(en.inheritedValue.replace('{value}', 'low'))
    expect(input(en.requestTimeout).placeholder).toBe('1000')
    expect(input(en.streamIdleTimeout).placeholder).toBe('2000')
  })

  it('offers the protocol\'s levels and keeps a stored level outside them selectable', () => {
    setup(piAiNamespace({ api: 'google-generative-ai', apiKeyEnv: 'GEMINI_KEY', reasoning: 'max' }))
    expect([...reasoning().options].map(option => option.value)).toEqual(['', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'])
    expect(reasoning().value).toBe('max')
  })

  it.each([
    [() => en.requestTimeout, '1.5', en.valueInteger],
    [() => en.requestTimeout, '-1', en.valueMin.replace('{min}', '0')],
    [() => en.streamIdleTimeout, '0', en.valuePositive],
    [() => en.streamIdleTimeout, '3000000000', en.valueMax.replace('{max}', '2147483647')],
    [() => en.streamIdleTimeout, '1h', en.valueNumber],
  ])('refuses a timeout outside its schema bounds (%#)', async (label, value, message) => {
    const { writeSettings } = setup(piAiNamespace({ api: 'openai-completions' }))
    fireEvent.change(input(label()), { target: { value } })
    expect(input(label()).value).toBe(value)
    expect(screen.getByText(message).id).toBe('xeon-request-failure')
    expect(input(label()).getAttribute('aria-invalid')).toBe('true')
    expect(input(label()).getAttribute('aria-describedby')).toBe('xeon-request-failure')
    // Folding the section and pressing Apply unfolds it again and writes nothing.
    fireEvent.click(screen.getByRole('button', { name: en.customized }))
    fireEvent.click(apply())
    await settled()
    expect(screen.getByRole('button', { name: en.customized }).getAttribute('aria-expanded')).toBe('true')
    expect(writeSettings).not.toHaveBeenCalled()
  })

  it('shows only the fields the profile schema declares', () => {
    const namespace: SettingsNamespaceView = {
      ns: 'llm-deepseek',
      schema: json(Schema.object({
        baseURL: Schema.string(),
        models: Schema.array(Schema.object({ id: Schema.string() })),
        reasoning: Schema.string(),
        streamIdleTimeoutMs: Schema.number().min(Number.MIN_VALUE).default(300_000),
        compat: Schema.string(),
        requestImageMediaTypes: Schema.array(Schema.string()),
      })),
      value: {}, base: {}, user: {}, autoGenerate: true, applies: 'live', secrets: [], revision: 0,
    }
    render(<ProviderEditor provider="deepseek" displayName="DeepSeek" namespace={namespace} schema={settingsSchema}
      settingsPath={[]} operations={{
        storeCredential: vi.fn(), removeCredential: vi.fn(), writeSettings: vi.fn(), discoverModels: vi.fn(),
      }} t={key => en[key]} readOnly={false} onClose={vi.fn()} />)
    expect(screen.queryByRole('combobox', { name: en.requestReasoning })).toBeNull()
    expect(screen.queryByLabelText(en.requestTimeout)).toBeNull()
    expect(input(en.streamIdleTimeout).placeholder).toBe('300000')
    expect(screen.queryByText(en.compat)).toBeNull()
    expect(screen.queryByRole('group', { name: en.requestImageFormats })).toBeNull()
  })
})

describe('provider image formats', () => {
  it('offers the schema\'s formats and shows the composition layer\'s selection until one is drafted', async () => {
    const { writeSettings, onClose } = setup(piAiNamespace({ api: 'openai-completions' }, {
      api: 'openai-completions', requestImageMediaTypes: ['image/png', 'image/jpeg'],
    }))
    expect(formatBoxes().map(box => box.labels?.[0]?.textContent)).toEqual(['PNG', 'JPEG', 'WebP', 'GIF'])
    expect(formatGroup().getAttribute('aria-describedby')).toBe('xeon-image-formats-hint')
    expect(document.getElementById('xeon-image-formats-hint')?.textContent).toBe(en.requestImageFormatsHint)
    expect(checkedFormats()).toEqual(['PNG', 'JPEG'])

    fireEvent.click(format('JPEG'))
    fireEvent.click(format('WebP'))
    expect(checkedFormats()).toEqual(['PNG', 'WebP'])
    fireEvent.click(apply())
    await waitFor(() => { expect(onClose).toHaveBeenCalledWith(true) })
    expect(opsOf(writeSettings)).toEqual([
      { op: 'set', path: [...PATH, 'requestImageMediaTypes'], value: ['image/png', 'image/webp'] },
    ])
  })

  it('removes the stored list once every format is unchecked', async () => {
    const { writeSettings, onClose } = setup(piAiNamespace({ api: 'openai-completions', requestImageMediaTypes: ['image/webp'] }))
    expect(checkedFormats()).toEqual(['WebP'])
    fireEvent.click(format('WebP'))
    expect(checkedFormats()).toEqual([])
    fireEvent.click(apply())
    await waitFor(() => { expect(onClose).toHaveBeenCalledWith(true) })
    expect(opsOf(writeSettings)).toEqual([{ op: 'unset', path: [...PATH, 'requestImageMediaTypes'] }])
  })

  it('refuses a selection without PNG or WebP until one is checked', async () => {
    const { writeSettings, onClose } = setup(piAiNamespace({ api: 'openai-completions', requestImageMediaTypes: ['image/png', 'image/jpeg'] }))
    fireEvent.click(format('PNG'))
    expect(screen.getByText(en.requestImageFormatsAlpha).id).toBe('xeon-request-failure')
    for (const box of formatBoxes()) {
      expect(box.getAttribute('aria-invalid')).toBe('true')
      expect(box.getAttribute('aria-describedby')).toBe('xeon-request-failure')
    }
    expect(input(en.requestTimeout).getAttribute('aria-invalid')).toBe('false')
    // Folding the section and pressing Apply unfolds it again, focuses the first format, and writes nothing.
    fireEvent.click(screen.getByRole('button', { name: en.customized }))
    fireEvent.click(apply())
    await settled()
    expect(screen.getByRole('button', { name: en.customized }).getAttribute('aria-expanded')).toBe('true')
    expect(document.activeElement).toBe(format('PNG'))
    expect(writeSettings).not.toHaveBeenCalled()

    fireEvent.click(format('WebP'))
    expect(screen.queryByText(en.requestImageFormatsAlpha)).toBeNull()
    expect(format('JPEG').getAttribute('aria-invalid')).toBe('false')
    fireEvent.click(apply())
    await waitFor(() => { expect(onClose).toHaveBeenCalledWith(true) })
    expect(opsOf(writeSettings)).toEqual([
      { op: 'set', path: [...PATH, 'requestImageMediaTypes'], value: ['image/jpeg', 'image/webp'] },
    ])
  })
})

describe('provider compatibility', () => {
  it('opens on the stored switches and writes field by field', async () => {
    const { writeSettings, onClose } = setup(piAiNamespace(XEON))
    expect(providerFold().open).toBe(true)
    const fold = within(providerFold())
    expect(fold.getByText(en.compatHint)).toBeTruthy()
    expect(fold.getByRole('switch', { name: 'supportsDeveloperRole' }).getAttribute('aria-checked')).toBe('false')
    expect(fold.getByLabelText<HTMLSelectElement>('maxTokensField').value).toBe('1')
    expect(fold.getByText('chatTemplateKwargs')).toBeTruthy()

    fireEvent.click(fold.getByRole('button', { name: `${en.compatReset} supportsDeveloperRole` }))
    fireEvent.click(fold.getByRole('switch', { name: 'supportsStore' }))
    fireEvent.change(fold.getByLabelText('vllmPriority'), { target: { value: '1' } })
    fireEvent.click(apply())
    await waitFor(() => { expect(onClose).toHaveBeenCalledWith(true) })
    expect(opsOf(writeSettings)).toEqual([
      { op: 'set', path: [...PATH, 'compat', 'supportsStore'], value: true },
      { op: 'set', path: [...PATH, 'compat', 'vllmPriority'], value: 1 },
      { op: 'unset', path: [...PATH, 'compat', 'supportsDeveloperRole'] },
    ])
  })

  it('removes the whole field once every switch is reset', async () => {
    const { writeSettings, onClose } = setup(piAiNamespace(XEON))
    const fold = within(providerFold())
    fireEvent.click(fold.getByRole('button', { name: `${en.compatReset} supportsDeveloperRole` }))
    fireEvent.change(fold.getByLabelText('maxTokensField'), { target: { value: '' } })
    expect(fold.getByLabelText<HTMLSelectElement>('maxTokensField').selectedOptions[0]?.textContent).toBe(en.compatAutomatic)
    fireEvent.click(apply())
    await waitFor(() => { expect(onClose).toHaveBeenCalledWith(true) })
    expect(opsOf(writeSettings)).toEqual([{ op: 'unset', path: [...PATH, 'compat'] }])
  })

  it('starts folded and unfolds both sections when Apply finds a refused switch', async () => {
    const { writeSettings } = setup(piAiNamespace({ api: 'openai-completions' }, { compat: { maxTokensField: 'max_tokens' } }))
    expect(providerFold().open).toBe(false)
    const fold = within(providerFold())
    expect(fold.getByLabelText<HTMLSelectElement>('maxTokensField').selectedOptions[0]?.textContent)
      .toBe(en.inheritedValue.replace('{value}', 'max_tokens'))
    fireEvent.click(fold.getByRole('switch', { name: 'supportsStore' }))
    fireEvent.change(fold.getByLabelText('vllmPriority'), { target: { value: '0.5' } })
    expect(document.getElementById('xeon-compat-failure')?.textContent).toBe(en.valueInteger)
    fireEvent.click(screen.getByRole('button', { name: en.customized }))
    fireEvent.click(apply())
    await settled()
    expect(screen.getByRole('button', { name: en.customized }).getAttribute('aria-expanded')).toBe('true')
    expect(providerFold().open).toBe(true)
    expect(writeSettings).not.toHaveBeenCalled()
  })

  it('ignores refused stored fields while only the credential is edited', async () => {
    const stored = piAiNamespace({ ...XEON, compat: { vllmPriority: 0.5 }, timeoutMs: -1, requestImageMediaTypes: ['image/jpeg'] })
    const { writeSettings, onClose } = setup(stored, { credentialOnly: true })
    expect(screen.queryByText(en.compat)).toBeNull()
    fireEvent.change(input(en.keyInput), { target: { value: 'sk-test' } })
    fireEvent.click(apply())
    await waitFor(() => { expect(onClose).toHaveBeenCalledWith(true) })
    expect(writeSettings).not.toHaveBeenCalled()
  })
})

describe('model compatibility', () => {
  const unfoldRow = () => { fireEvent.click(screen.getByRole('button', { name: `${en.modelAdvanced} 1` })) }
  const rowFold = () => screen.getByText(en.modelCompatHint).closest('details') as HTMLDetailsElement

  it('edits a row\'s switches over the provider\'s', async () => {
    const { writeSettings, onClose } = setup(piAiNamespace(XEON))
    unfoldRow()
    expect(rowFold().open).toBe(true)
    const fold = within(rowFold())
    expect(fold.getByLabelText<HTMLSelectElement>('thinkingFormat 1').selectedOptions[0]?.textContent).toBe('deepseek')
    // Unset row fields name what the route as drafted supplies.
    expect(fold.getByLabelText<HTMLSelectElement>('maxTokensField 1').selectedOptions[0]?.textContent)
      .toBe(en.inheritedValue.replace('{value}', 'max_tokens'))
    expect(fold.getByText(en.compatDefault)).toBeTruthy()

    fireEvent.change(fold.getByLabelText('thinkingFormat 1'), { target: { value: '' } })
    fireEvent.click(apply())
    await waitFor(() => { expect(onClose).toHaveBeenCalledWith(true) })
    const { compat: _compat, ...row } = XEON.models[0] as Record<string, unknown>
    expect(opsOf(writeSettings)).toEqual([{ op: 'set', path: [...PATH, 'models'], value: [row] }])
  })

  it('reads an unset row field from the composition layer when the route sets none', () => {
    setup(piAiNamespace({ api: 'openai-completions', models: [{ id: 'local' }] }, { compat: { maxTokensField: 'max_completion_tokens' } }))
    unfoldRow()
    expect(rowFold().open).toBe(false)
    expect(within(rowFold()).getByLabelText<HTMLSelectElement>('maxTokensField 1').selectedOptions[0]?.textContent)
      .toBe(en.inheritedValue.replace('{value}', 'max_completion_tokens'))
  })

  it('unfolds a folded row whose switch a save refuses', async () => {
    const { writeSettings } = setup(piAiNamespace({ api: 'openai-completions', models: [{ id: 'local', compat: { vllmPriority: 'soon' } }] }))
    expect(screen.queryByText(en.modelCompatHint)).toBeNull()
    fireEvent.click(apply())
    await settled()
    expect(writeSettings).not.toHaveBeenCalled()
    expect(rowFold().open).toBe(true)
    expect(within(rowFold()).getByLabelText('vllmPriority 1').getAttribute('aria-invalid')).toBe('true')
    // Once the field is fixed the save goes through.
    fireEvent.change(within(rowFold()).getByLabelText('vllmPriority 1'), { target: { value: '3' } })
    fireEvent.click(apply())
    await waitFor(() => { expect(writeSettings).toHaveBeenCalled() })
    expect(opsOf(writeSettings)).toEqual([{ op: 'set', path: [...PATH, 'models'], value: [{ id: 'local', compat: { vllmPriority: 3 } }] }])
  })
})
