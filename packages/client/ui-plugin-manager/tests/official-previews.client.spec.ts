import { afterEach, describe, expect, it, vi } from 'vitest'
import { bundledOfficialPreviews, officialPreviewFile, type OfficialPreviewMap } from '../src/client/official-previews.ts'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('official preview convention lookup', () => {
  it('returns an empty map when the build-time define is absent and reads it when present', () => {
    expect(bundledOfficialPreviews()).toEqual({})
    const map: OfficialPreviewMap = { '@deepseek-ai/dsh-experimental-forge-bundle': true }
    vi.stubGlobal('__DSH_OFFICIAL_PREVIEWS__', map)
    expect(bundledOfficialPreviews()).toEqual(map)
  })

  it('names preview.svg for a package in the map and nothing for one outside it', () => {
    const previews: OfficialPreviewMap = { '@deepseek-ai/with-preview': true }
    expect(officialPreviewFile('@deepseek-ai/with-preview', previews)).toBe('preview.svg')
    expect(officialPreviewFile('@deepseek-ai/unknown', previews)).toBeUndefined()
  })
})
