/** The shipped Web composition keeps Office conversion. */
import { fileURLToPath } from 'node:url'
import { loadOverlayPatches } from '@deepseek-ai/dsh-app-boot'
import { expect, test } from 'vitest'

const rows = loadOverlayPatches('office-composition', fileURLToPath(new URL('../cordis.patch.yml', import.meta.url)))
  .flatMap(patch => patch.insert ?? [])

test('every profile retains PDF conversion', () => {
  expect(rows.filter(row => row.name === '@deepseek-ai/dsh-office-kit').map(row => row.id)).toEqual(['office-kit'])
})
