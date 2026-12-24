/** Official plugin display metadata and artwork stay reviewable without native rendering. */
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

it('presents the preinstalled Desktop experiment with its document artwork', () => {
  const en: unknown = JSON.parse(readFileSync(new URL('../locale/en.json', import.meta.url), 'utf8'))
  const icon = readFileSync(new URL('../icon.svg', import.meta.url), 'utf8')
  expect({ en, icon }).toMatchSnapshot()
})
