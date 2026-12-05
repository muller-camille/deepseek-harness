// @vitest-environment jsdom
/** The MediaWiki row page: its registration and unload, and the summary and page views. */

import { Context } from '@deepseek-ai/cordis'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { bindSnapshotSelector, makeTranslate, stubConfigForm } from '@deepseek-ai/dsh-client-test-runtime'
import { SettingsListPageForm, type SettingsListPageInjected } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { SlotRegistry } from '@deepseek-ai/dsh-client-ui-renderer/client'
import { apply, inject } from '../src/client/index.ts'
import { en, NS, zh } from '../src/client/locales.ts'
import { WIKI_SETTINGS } from '../src/client/settings.ts'
import { WikiSettings, type WikiSettingsProps } from '../src/client/WikiSettings.tsx'

afterEach(cleanup)

interface WikiSection {
  wikis: { id: string; description?: string; apiUrl: string }[]
  timeoutMs: number
  maxContentChars: number
  searchLimit: number
}

const ENWIKI = { id: 'enwiki', description: 'English', apiUrl: 'http://wiki.intranet/w/api.php' }
const SECTION: WikiSection = { wikis: [ENWIKI], timeoutMs: 15_000, maxContentChars: 40_000, searchLimit: 10 }

describe('mediawiki browser plugin', () => {
  it('registers the row page over the mediawiki entry with its dictionaries, and unregisters on unload', async () => {
    const ctx = new Context()
    const form = stubConfigForm<WikiSection>()
    ctx.provide('configForms', {
      get: (name: string) => {
        if (name !== 'mediawiki') throw new Error(`no form expected for the entry ${name}`)
        return form.scope
      },
    } as never)
    await ctx.plugin(SlotRegistry)
    ctx.slots.register({ name: 'root', children: { 'plugins.row.config': { kind: 'keyed', scope: 'root' } } } as never, () => null)
    ctx.provide('locale', new LocaleRuntime(ctx))
    ctx.locale.setLocale('en')
    const fiber = ctx.plugin({ inject: [...inject], apply })
    await fiber.await()
    const entry = () => ctx.slots.entries('plugins.row.config').find(candidate => candidate.options.key === '@deepseek-ai/dsh-mediawiki#mediawiki')
    expect(inject).toEqual(['slots', 'locale', 'configForms'])
    expect(entry()?.component).toBe(WikiSettings)
    const hooks = (entry()?.inject?.() as Partial<SettingsListPageInjected> | undefined)?.hooks
    if (hooks === undefined) throw new Error('expected the row page face')
    form.publish({ status: 'ready', value: SECTION, base: SECTION, user: {}, writable: true, revision: 1 })
    expect(hooks.listPage.getSnapshot().list.rows.map(row => row.cells.id?.text)).toEqual(['enwiki'])
    expect(ctx.locale.bind(NS)('summary.other', { count: 2 })).toBe('2 wikis')
    ctx.locale.setLocale('zh')
    expect(ctx.locale.bind(NS)('summary.other', { count: 2 })).toBe(zh['summary.other'].replace('{count}', '2'))

    await fiber.dispose()
    expect(entry()).toBeUndefined()
    expect(form.listenerCount()).toBe(0)
    await ctx.fiber.dispose()
  })
})

function mount(view: 'page' | 'summary', section?: WikiSection) {
  const form = stubConfigForm<WikiSection>()
  if (section !== undefined) form.publish({ status: 'ready', value: section, base: section, user: {}, writable: true, revision: 2 })
  const page = new SettingsListPageForm(form.scope, WIKI_SETTINGS)
  const { hooks, ...actions } = page.inject()
  const props = { view, ...actions, useListPage: bindSnapshotSelector(hooks.listPage), t: makeTranslate(en) } as WikiSettingsProps
  return { form, page, rendered: render(<WikiSettings {...props} />) }
}

describe('WikiSettings', () => {
  it('counts the wikis in the summary view, and shows nothing while the Host does not serve the row', () => {
    const cases: [WikiSection | undefined, string][] = [
      [undefined, ''],
      [{ ...SECTION, wikis: [] }, 'No wikis'],
      [SECTION, '1 wiki'],
      [{ ...SECTION, wikis: [ENWIKI, { ...ENWIKI, id: 'it' }] }, '2 wikis'],
    ]
    for (const [section, text] of cases) {
      const m = mount('summary', section)
      expect(m.rendered.container.textContent).toBe(text)
      m.rendered.unmount()
      m.page.dispose()
    }
  })

  it('adds a wiki and a limit change through one save, and refuses an address that is not an api.php', async () => {
    const m = mount('page', SECTION)
    expect(screen.getByText(en['settings.wikis.hint'])).toBeTruthy()
    expect(screen.getByLabelText(en['settings.searchLimit']).getAttribute('inputmode')).toBe('numeric')
    fireEvent.click(screen.getByRole('button', { name: en['settings.add'] }))
    const added = screen.getByRole('group', { name: 'Wiki 2' })
    expect(within(added).getByLabelText(en['settings.apiUrl']).getAttribute('placeholder')).toBe('http://wiki.intranet/w/api.php')
    fireEvent.change(within(added).getByLabelText(en['settings.id']), { target: { value: 'it' } })
    const second = screen.getByRole('group', { name: 'it' })
    fireEvent.change(within(second).getByLabelText(en['settings.apiUrl']), { target: { value: 'http://it.intranet/wiki/Main_Page' } })
    fireEvent.click(screen.getByRole('button', { name: en['settings.save'] }))
    expect(within(second).getByLabelText(en['settings.apiUrl']).getAttribute('aria-invalid')).toBe('true')
    expect(m.form.mutate).not.toHaveBeenCalled()

    fireEvent.change(within(second).getByLabelText(en['settings.apiUrl']), { target: { value: ' http://it.intranet/w/api.php ' } })
    fireEvent.change(screen.getByLabelText(en['settings.searchLimit']), { target: { value: '5' } })
    fireEvent.click(screen.getByRole('button', { name: en['settings.save'] }))
    await vi.waitFor(() => { expect(m.form.mutate).toHaveBeenCalledOnce() })
    expect(m.form.mutate).toHaveBeenCalledWith([
      { op: 'set', path: ['wikis'], value: [ENWIKI, { id: 'it', apiUrl: 'http://it.intranet/w/api.php' }] },
      { op: 'set', path: ['searchLimit'], value: 5 },
    ], 2)
    m.rendered.unmount()
    m.page.dispose()
    expect(m.form.listenerCount()).toBe(0)
  })
})
