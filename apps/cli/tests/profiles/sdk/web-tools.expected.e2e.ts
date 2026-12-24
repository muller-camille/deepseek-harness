/**
 * Keyless comparison of the first model request of the shipped SDK profile with native tool execution and the Web
 * standard agent preset: tool names and schemas, system prompt sections, runtime context values, the session skill
 * catalog, the other injected messages, and the order of each sequence, for the top-level Agent with Team off and on.
 * Paths, clock readings and the time zone are normalized. Record differences in parity-exceptions.ts; unused
 * exceptions fail. Teammate scopes, PTC execution, SDK minimal, graphical context and optional runtime payloads are
 * outside this comparison; preset-parity.expected.e2e.ts compares every preset for the `sdk-preset` profile.
 */
import { expect, it } from 'vitest'
import { contextDifferences, contextFixture as fixture, names, runtimeLayers, type Inventory } from './fixtures/context-parity.ts'
import { assertParity } from './parity.ts'

const probe = new URL('./fixtures/parity-probe.mjs', import.meta.url).href

function assertContextParity(sdk: Inventory, web: Inventory): void {
  assertParity(runtimeLayers, contextDifferences(sdk, web))
}

it('compares the shipped model context and permits explicit opt-out', async (test) => {
  const collect = await fixture(test)
  const sdk = await collect('sdk')
  const web = await collect('web')
  assertContextParity(sdk, web)
  for (const side of [sdk, web]) expect(side.skills.size).toBeGreaterThan(0)
  // The `sdk` profile keeps live reload off; Web runs it.
  expect([sdk.hmr, web.hmr]).toEqual([false, true])
  expect(names(sdk)).toContain('plugin_manager')
  const optOut = await collect('sdk', [{ id: 'tool-plugin-manager', disabled: true }])
  expect(names(optOut)).not.toContain('plugin_manager')
  expect(() => { assertContextParity(optOut, web) }).toThrow('tool plugin_manager (web only)')
})

it('compares the shipped top-level Agent context with Team on', async (test) => {
  const collect = await fixture(test)
  const team = [{ id: 'agent-team', config: { maxTasks: 256, defaultEnabled: true } }]
  const sdk = await collect('sdk', team)
  const web = await collect('web', team)
  for (const side of [sdk, web]) expect(names(side)).toEqual(expect.arrayContaining(['team_task_create', 'team_task_list']))
  assertContextParity(sdk, web)
})

it('detects missing shared tools', async (test) => {
  const collect = await fixture(test)
  const web = await collect('web')
  for (const [id, tool] of [['present', 'present'], ['tool-ask-user', 'ask_user_question'], ['tool-schedule', 'schedule_create']]) {
    const missing = await collect('sdk', [{ id, disabled: true }])
    expect(() => { assertContextParity(missing, web) }).toThrow(`tool ${tool} (web only)`)
  }
})

it('detects one-sided additions', async (test) => {
  const collect = await fixture(test)
  const sdk = await collect('sdk')
  const web = await collect('web')
  const addition = [{ insert: [{ id: 'parity-probe', name: probe }] }]
  const webExtra = await collect('web', addition)
  expect(() => { assertContextParity(sdk, webExtra) }).toThrow('tool parity_probe (web only)')
  const sdkExtra = await collect('sdk', addition)
  expect(() => { assertContextParity(sdkExtra, web) }).toThrow('tool parity_probe (sdk only)')
  assertContextParity(sdkExtra, webExtra)
})
