import { describe, expect, it } from 'vitest'
import { HIDDEN_BUNDLES } from '@deepseek-ai/dsh-official-bundles'
import { listedInPlugins } from '../src/catalog.ts'
import type { BundleInfo } from '../src/types.ts'

/** A shipped optional bundle that is switched off, changed by `fields`. */
function bundle(fields: Partial<BundleInfo> = {}): BundleInfo {
  return {
    name: 'official-bundle', official: true, optional: true, availability: 'installation',
    enabled: false, installed: false, removable: false, rows: [], overrides: [], ...fields,
  }
}

describe('the bundles Plugins lists', () => {
  it('include a shipped optional bundle whether or not the profile selects it', () => {
    expect(listedInPlugins(bundle())).toBe(true)
    expect(listedInPlugins(bundle({ listedByDefault: true }))).toBe(true)
    expect(listedInPlugins(bundle({ enabled: true }))).toBe(true)
  })

  it('leave out a bundle that is not listed by default until the profile selects or installs it', () => {
    expect(listedInPlugins(bundle({ listedByDefault: false }))).toBe(false)
    expect(listedInPlugins(bundle({ listedByDefault: false, error: { code: 'incompatible-version' } }))).toBe(false)
    expect(listedInPlugins(bundle({ listedByDefault: false, enabled: true }))).toBe(true)
    expect(listedInPlugins(bundle({ listedByDefault: false, installed: true }))).toBe(true)
  })

  it.each([...HIDDEN_BUNDLES])('never include %s, also while it is selected, installed or reports an error', (name) => {
    expect(listedInPlugins(bundle({ name }))).toBe(false)
    expect(listedInPlugins(bundle({ name, enabled: true, installed: true, error: { code: 'incompatible-version' } }))).toBe(false)
  })

  it('include a third-party bundle only when the profile installed it or it reports an error', () => {
    const thirdParty = { name: 'third-party-bundle', official: false, optional: false } satisfies Partial<BundleInfo>
    expect(listedInPlugins(bundle(thirdParty))).toBe(false)
    expect(listedInPlugins(bundle({ ...thirdParty, enabled: true }))).toBe(false)
    expect(listedInPlugins(bundle({ ...thirdParty, installed: true }))).toBe(true)
    expect(listedInPlugins(bundle({ ...thirdParty, enabled: true, error: { code: 'not-bundle' } }))).toBe(true)
  })
})
