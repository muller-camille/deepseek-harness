// @vitest-environment jsdom
import { Context } from '@deepseek-ai/cordis'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { describe, expect, it } from 'vitest'
import { dictionaries, en } from '../src/client/locales.ts'

describe('Timeline labels', () => {
  it('registers all dictionaries without changing its language selector', async () => {
    const ctx = new Context()
    const locale = new LocaleRuntime(ctx, undefined, { languages: ['en'], preference: null })
    try {
      const before = locale.getSnapshot().locales.map(item => item.id)
      const off = locale.register('timeline', dictionaries)
      expect(locale.getSnapshot().locales.map(item => item.id)).toEqual(before)
      expect(before).toEqual(['en'])
      expect(locale.bind('timeline')('title')).toBe(en.title)
      off()
      expect(locale.bind('timeline')('title')).toBe('title')
    } finally {
      await ctx.fiber.dispose()
    }
  })
})
