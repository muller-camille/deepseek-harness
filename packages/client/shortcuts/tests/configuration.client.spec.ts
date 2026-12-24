import { describe, expect, it } from 'vitest'
import { bindingIssue, editShortcutDocument, effectiveShortcuts, normalizeBinding, overlappingBindings, parseBinding,
  parseShortcutDocument } from '../src/protocol.ts'
import type { ShortcutCommandId, ShortcutDefinition, ShortcutDocument } from '../src/protocol.ts'

const id = (value: string) => value as ShortcutCommandId
it('distinguishes identical two-key chords from pairs sharing only one key', () => {
  const left = { code: 'KeyA', secondCode: 'KeyB', modifiers: [] }
  expect(overlappingBindings(left, { code: 'KeyB', secondCode: 'KeyA', modifiers: [] })).toBe(true)
  expect(overlappingBindings(left, { code: 'KeyB', secondCode: 'KeyC', modifiers: [] })).toBe(false)
})
it.each(['macos', 'windows', 'linux'] as const)('accepts Mod+Shift+Period on %s without permitting shift-only bindings', (platform) => {
  const binding = normalizeBinding({ code: 'Period', modifiers: ['primary', 'shift'] }, platform)
  expect(bindingIssue(binding, platform)).toBeNull()
  for (const code of ['Period', 'F12', 'KeyJ']) {
    expect(bindingIssue(normalizeBinding({ code, modifiers: ['shift'] }, platform), platform)).toBe('modifier-required')
  }
})
it('reserves the macOS control-command combination', () => {
  expect(bindingIssue({ code: 'KeyB', modifiers: ['control', 'meta'] }, 'macos')).toBe('reserved')
})
const chord = (code: string) => ({ code, modifiers: ['primary', 'alt'] as const })
const primary = (code: string) => ({ code, modifiers: ['primary'] as const })
const definitions: readonly ShortcutDefinition[] = [
  { id: id('test.one'), defaults: { 'web:macos': chord('KeyB'), 'web:windows': chord('KeyB') } },
  { id: id('test.two'), defaults: { 'web:macos': chord('KeyJ'), 'web:windows': chord('KeyJ') } },
]

describe('preference document validation and conflict resolution', () => {
  it('distinguishes inherited, cleared, reset, and dormant preferences without touching other profiles', () => {
    const document: ShortcutDocument = { schemaVersion: 1, profiles: {
      'web:macos': { 'dormant.command': chord('KeyU'), 'test.one': null },
      'web:windows': { 'test.one': primary('Slash') },
    } }
    expect(parseShortcutDocument(JSON.stringify(document))).toEqual(document)
    expect(effectiveShortcuts(definitions, document, 'macos')[0]).toMatchObject({ modified: true, binding: null })
    const reset = editShortcutDocument(document, { type: 'reset', id: id('test.one') }, 'macos')
    expect(reset.profiles['web:macos']).toEqual({ 'dormant.command': chord('KeyU') })
    expect(effectiveShortcuts(definitions, reset, 'macos')[0]).toMatchObject({ modified: false, binding: { code: 'KeyB' } })
    expect(editShortcutDocument(document, { type: 'reset-all' }, 'macos').profiles)
      .toEqual({ 'web:macos': {}, 'web:windows': document.profiles['web:windows'] })
  })

  it.each(['{', 'null', '[]', '{"schemaVersion":0,"profiles":{}}', '{"schemaVersion":1,"profiles":{"alien":{}}}',
    '{"schemaVersion":1,"profiles":{"native:macos":{}}}',
    '{"schemaVersion":1,"profiles":{"web:macos":{"bad":null}}}', '{"schemaVersion":1,"profiles":{},"extra":1}',
    '{"schemaVersion":1,"profiles":{"web:macos":{"test.one":{"code":"KeyB","modifiers":["bogus"]}}}}',
    '{"schemaVersion":1,"profiles":{"web:macos":{"test.one":{"code":"KeyA","secondCode":"KeyB","modifiers":[]}}}}',
    '{"schemaVersion":2,"profiles":{"web:macos":{"test.one":{"code":"KeyA","secondCode":"KeyA","modifiers":[]}}}}',
    '{"schemaVersion":2,"profiles":{"web:macos":{"test.one":{"code":"KeyA","secondCode":1,"modifiers":[]}}}}'])('retains invalid documents: %s', (raw) => {
    expect(parseShortcutDocument(raw)).toBe('invalid')
  })
  it('reports a fixed reservation as a conflict of the editable binding that overlaps it', () => {
    const fixed: ShortcutDefinition = { id: id('menu.dismiss'), defaults: {}, fixed: [chord('KeyB')] }
    expect(effectiveShortcuts([...definitions, fixed], { schemaVersion: 1, profiles: {} }, 'macos')
      .map(row => [row.id, row.conflicts])).toEqual([[id('test.one'), [id('menu.dismiss')]], [id('test.two'), []]])
  })
  it('refuses future versions without interpreting their fields', () => {
    expect(parseShortcutDocument('{"schemaVersion":3,"profiles":17}')).toBe('future')
    expect(parseShortcutDocument(null)).toEqual({ schemaVersion: 1, profiles: {} })
    expect(() => parseBinding({ code: 'KeyB', modifiers: ['primary'], extra: true })).toThrow()
    expect(() => parseBinding({ code: 'Unknown', modifiers: [] })).toThrow()
  })

  it('lets explicit overrides displace new defaults, but disables both conflicting explicit overrides', () => {
    const document: ShortcutDocument = { schemaVersion: 1, profiles: { 'web:windows': { 'test.one': chord('KeyJ') } } }
    const rows = effectiveShortcuts(definitions, document, 'windows')
    expect(rows.map(row => row.conflicts)).toEqual([[], [id('test.one')]])
    const both = editShortcutDocument(document, { type: 'set', id: id('test.two'), binding: { code: 'KeyJ', modifiers: ['control', 'alt'] } }, 'windows')
    expect(effectiveShortcuts([...definitions].reverse(), both, 'windows').map(row => row.conflicts))
      .toEqual([[id('test.one')], [id('test.two')]])
  })

  it('keeps Linux reservations and its limited browser set', () => {
    const platform = 'linux'
    const check = (code: string, modifiers: readonly ('primary' | 'control' | 'alt' | 'shift' | 'meta')[]) =>
      bindingIssue(normalizeBinding({ code, modifiers }, platform), platform)
    for (const code of ['KeyC', 'KeyV', 'KeyX', 'KeyZ', 'KeyY', 'KeyQ', 'Tab', 'Escape', 'Space', 'Enter']) expect(check(code, ['primary'])).toBe('reserved')
    expect(check('KeyA', ['primary'])).toBe('reserved')
    expect(check('KeyJ', [])).toBe('modifier-required')
    expect(check('KeyJ', ['shift'])).toBe('modifier-required')
    for (const code of ['KeyN', 'KeyP', 'KeyW', 'KeyR', 'KeyO', 'KeyJ']) expect(check(code, ['primary'])).toBe('unsupported-browser')
    for (const code of ['Comma', 'Period']) expect(check(code, ['primary', 'shift'])).toBeNull()
    expect(check('Slash', ['primary'])).toBeNull()
    expect(check('F4', ['alt'])).toBe('reserved')
    expect(check('KeyL', ['meta', 'control'])).toBe('reserved')
  })

  it.each(['macos', 'windows'] as const)('accepts three and four distinct modifiers on %s and still detects conflicts', (platform) => {
    for (const modifiers of [
      ['control', 'alt', 'shift'], ['control', 'alt', 'meta'], ['control', 'shift', 'meta'],
      ['alt', 'shift', 'meta'], ['control', 'alt', 'shift', 'meta'],
    ] as const) {
      for (const code of ['KeyN', 'KeyR', 'KeyX', 'Tab', 'F4']) {
        expect(bindingIssue(normalizeBinding({ code, modifiers }, platform), platform)).toBeNull()
      }
    }
    const binding = { code: 'KeyX', modifiers: ['primary', 'alt', 'shift'] as const }
    let document: ShortcutDocument = { schemaVersion: 1, profiles: {} }
    for (const entry of definitions) document = editShortcutDocument(document, { type: 'set', id: entry.id, binding }, platform)
    expect(effectiveShortcuts(definitions, document, platform).map(row => row.conflicts))
      .toEqual([[id('test.two')], [id('test.one')]])
    expect(bindingIssue(normalizeBinding({ code: 'KeyN', modifiers: [] }, platform), platform)).toBe('modifier-required')
    expect(bindingIssue(normalizeBinding(primary('KeyC'), platform), platform)).toBe('reserved')
  })

  it('counts expanded distinct modifiers and keeps Linux reservations', () => {
    expect(normalizeBinding({ code: 'KeyX', modifiers: ['primary', 'meta', 'shift'] }, 'macos').modifiers).toEqual(['shift', 'meta'])
    expect(bindingIssue(normalizeBinding({ code: 'KeyN', modifiers: ['primary', 'control', 'control'] }, 'windows'), 'windows')).toBe('unsupported-browser')
    expect(bindingIssue(normalizeBinding({ code: 'KeyN', modifiers: ['control', 'alt', 'shift'] }, 'linux'), 'linux')).toBe('unsupported-browser')
  })

  it('selects each owner-declared profile without inheriting or rewriting another profile', () => {
    const entry: ShortcutDefinition = { id: id('page.refresh'), defaults: {
      'web:macos': { code: 'KeyP', modifiers: ['primary', 'shift'] },
      'web:windows': { code: 'KeyJ', modifiers: ['primary', 'alt'] },
    } }
    const document: ShortcutDocument = { schemaVersion: 1, profiles: {} }
    const effective = (platform: 'macos' | 'windows' | 'linux', source = document) =>
      effectiveShortcuts([entry], source, platform)[0]?.binding
    expect(effective('macos')).toEqual({ code: 'KeyP', modifiers: ['shift', 'meta'] })
    expect(effective('windows')).toEqual({ code: 'KeyJ', modifiers: ['control', 'alt'] })
    expect(effective('linux')).toBeNull()
    const override = editShortcutDocument(document, { type: 'set', id: entry.id, binding: null }, 'macos')
    expect(effective('macos', override)).toBeNull()
    const reset = editShortcutDocument(override, { type: 'reset', id: entry.id }, 'macos')
    expect(effective('macos', reset)).toEqual({ code: 'KeyP', modifiers: ['shift', 'meta'] })
  })

  it('keeps browser admission separate from per-profile default selection', () => {
    for (const platform of ['macos', 'windows'] as const) {
      const modifier = platform === 'macos' ? 'meta' : 'control'
      for (const other of ['alt', 'shift'] as const) {
        expect(bindingIssue(normalizeBinding({ code: 'KeyX', modifiers: [modifier, other] }, platform), platform)).toBeNull()
      }
    }
    expect(bindingIssue(normalizeBinding(primary('Backquote'), 'macos'), 'macos')).toBe('unsupported-browser')
    expect(bindingIssue(normalizeBinding({ code: 'KeyB', modifiers: ['alt'] }, 'macos'), 'macos')).toBe('reserved')
    expect(bindingIssue(normalizeBinding(primary('KeyN'), 'windows'), 'windows')).toBe('unsupported-browser')
  })
})
