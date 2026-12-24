/**
 * Static comparison of every plugin row of the shipped `sdk-preset` profile with the Web composition, read from
 * `dsh --dump-config` without booting. The agent preset declarations must be equal. A Host row compares with the
 * Web Host row of the same id, and a row enabled on one side only is reported. Rows switched off on both sides
 * are not compared, and neither are Web rows of browser UI plugins (`@deepseek-ai/dsh-client-ui-*`), which a
 * composition without a browser cannot mount. Record differences in `presetConfigParityExceptions`.
 */
import { expect, it, type TestContext } from 'vitest'
import { configDumper, leaves, literal, PRESET, type Row } from './fixtures/config-rows.ts'
import { presetConfigParityExceptions } from './parity-exceptions.ts'
import { assertParity, compareEntries, type ParityDifference } from './parity.ts'

const UI_PLUGIN = /^@deepseek-ai\/dsh-client-ui-/u

interface Leaf { name?: string; disabled: unknown }

/** The preset declaration rows of one composition, by row id. */
function declarations(rows: readonly Row[]): Map<string, unknown> {
  return new Map(rows.filter(row => row.name === PRESET).map(row => [row.id!, literal(row)]))
}

/**
 * Pair the Host rows of both sides. A row takes part when at least one side enables it; a side that lacks the row or
 * a Web-only UI plugin row contributes nothing.
 */
function hostDifferences(sdkRows: readonly Row[], webRows: readonly Row[]): ParityDifference[] {
  const host = (rows: readonly Row[]) => leaves(rows.filter(row => row.name !== PRESET)) as Map<string, Leaf>
  const [sdk, web] = [host(sdkRows), host(webRows)]
  const enabled = (leaf: Leaf | undefined): boolean => leaf !== undefined && leaf.disabled !== true
  const comparedSdk = new Map<string, unknown>()
  const comparedWeb = new Map<string, unknown>()
  for (const id of new Set([...sdk.keys(), ...web.keys()])) {
    const [left, right] = [sdk.get(id), web.get(id)]
    if (!enabled(left) && !enabled(right)) continue
    if (left === undefined && UI_PLUGIN.test(right?.name ?? '')) continue
    if (left !== undefined) comparedSdk.set(id, left)
    if (right !== undefined) comparedWeb.set(id, right)
  }
  return compareEntries('config', 'config', comparedSdk, comparedWeb)
}

async function fixture(test: TestContext) {
  /** The dump leaves `!!js` unevaluated. */
  const dump = await configDumper(test)
  const web = await dump('web')
  return {
    web,
    /** @param patches - overlay rows for the SDK side. */
    sdk: (patches: object[] = []) => dump('sdk-preset', patches),
  }
}

it('declares the same agent presets as Web', async (test) => {
  const { web, sdk } = await fixture(test)
  const declared = declarations(web)
  expect(declared.size).toBeGreaterThan(0)
  expect(declarations(await sdk())).toEqual(declared)
})

it('compares the Host rows with the Web composition', async (test) => {
  const { web, sdk } = await fixture(test)
  assertParity(['config'], hostDifferences(await sdk(), web), presetConfigParityExceptions)
})

it('detects a one-sided Host row change, an SDK-only row, and a row only Web enables', async (test) => {
  const { web, sdk } = await fixture(test)
  const changed = hostDifferences(await sdk([
    { id: 'hmr', disabled: true },
    { id: 'subagent-model-selection-settings', disabled: true },
    { insert: [{ id: 'parity-sdk-only', name: '@deepseek-ai/dsh-tool-present' }] },
  ]), web)
  const failure = (): void => { assertParity(['config'], changed, presetConfigParityExceptions) }
  expect(failure).toThrow('config hmr:/disabled (differs)')
  expect(failure).toThrow('config subagent-model-selection-settings:/disabled (differs)')
  expect(failure).toThrow('config parity-sdk-only (sdk only)')
})
