/** Locale resources reject invisible translation-service characters. */
import { expect, it } from 'vitest'
import { hasInvisibleLocaleCharacters } from './shipped-locales.ts'

it.each(['\u200b', '\ufeff'])('rejects an invisible translation character', (character) => {
  expect(hasInvisibleLocaleCharacters(`text${character}text`)).toBe(true)
  expect(hasInvisibleLocaleCharacters('normal text')).toBe(false)
})
