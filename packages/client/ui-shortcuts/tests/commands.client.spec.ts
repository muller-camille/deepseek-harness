// @vitest-environment jsdom
import { describe, expect, onTestFinished, vi } from 'vitest'
import { createElement, useSyncExternalStore } from 'react'
import { act, cleanup, render } from '@testing-library/react'
import { createClientTest, webApp } from '@deepseek-ai/dsh-client-test-runtime/src/assembly/index.ts'
import { Modal } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type {} from '@deepseek-ai/dsh-client-shortcuts/client'
import type { ReferenceInjected } from '../src/client/Reference.tsx'
import type { createShortcutsStore } from '../src/client/store.ts'

const it = createClientTest({ roster: webApp })

describe('assembled shortcut command owners', () => {
  it('registers the Web defaults and removes commands on owner unload', async ({ start }) => {
    const client = await start()
    const shortcuts = client.ctx.shortcuts
    const overlay = client.ctx.slots.entries('shell.overlay').find(entry => entry.options.id === 'shortcuts')!
    const injected: Partial<ReferenceInjected> | undefined = overlay.inject?.()
    if (injected?.hooks === undefined || injected.describeBinding === undefined || injected.edit === undefined) {
      throw new Error('expected the shortcut reference actions')
    }
    expect(injected.hooks.catalog).toBe(shortcuts.catalog)
    await vi.waitFor(() => { expect(shortcuts.config.getSnapshot().status).toBe('ready') })
    expect(injected.describeBinding(null).keys).toEqual([])
    const shortcut = shortcuts.catalog.getSnapshot().find(row => row.id === 'shortcuts.open')!
    expect((await injected.edit({ type: 'reset', id: shortcut.id }, shortcuts.config.getSnapshot().revision)).status).toBe('saved')
    const row = client.ctx.slots.entries('settings.general.group.interaction.item').find(entry => entry.options.id === 'shortcuts')!
    const rowInjected: Partial<ReferenceInjected> | undefined = row.inject?.()
    expect(rowInjected?.hooks?.catalog).toBe(shortcuts.catalog)
    const ownerIds = ['settings.open', 'shortcuts.open', 'sidebar.left.toggle']
    const ownedRows = () => shortcuts.catalog.getSnapshot().filter(row => ownerIds.includes(row.id))
    expect(ownedRows().map(row => row.id).sort()).toEqual(ownerIds)
    expect(ownedRows().filter(row => row.keys.length > 0).map(row => row.id)).toEqual(['shortcuts.open'])
    const conversationIds = ['fixed.send', 'fixed.newline', 'fixed.complementary', 'fixed.slash', 'fixed.mention', 'response.stop']
    const fixedIds = () => shortcuts.fixedCatalog.getSnapshot().map(row => row.id)
    expect(fixedIds()).toEqual(expect.arrayContaining(conversationIds))
    expect(shortcuts.fixedCatalog.getSnapshot().find(row => row.id === 'response.stop'))
      .toMatchObject({ group: 'input', keys: ['Esc', 'Esc'] })
    await client.unload('@deepseek-ai/dsh-client-ui-shortcuts')
    expect(fixedIds()).toEqual(expect.arrayContaining(conversationIds))
    expect(fixedIds()).not.toContain('fixed.move')
    await client.unload('@deepseek-ai/dsh-client-ui-conversation')
    for (const id of conversationIds) expect(fixedIds()).not.toContain(id)
    for (const owner of ['ui-settings-general', 'ui-layout']) await client.unload(`@deepseek-ai/dsh-client-${owner}`)
    expect(ownedRows()).toEqual([])
    expect(shortcuts.fixedCatalog.getSnapshot().some(row => row.id.startsWith('fixed.'))).toBe(false)
  }, 60_000)

  it('opens the reference with Mod+/, closes it while it is in front, and yields to a foreign dialog', async ({ start }) => {
    const foreign = document.createElement('div')
    foreign.setAttribute('role', 'dialog')
    foreign.setAttribute('aria-modal', 'true')
    onTestFinished(() => { cleanup(); foreign.remove() })
    const client = await start()
    await vi.waitFor(() => { expect(client.ctx.shortcuts.config.getSnapshot().status).toBe('ready') })
    const overlay = client.ctx.slots.entries('shell.overlay').find(entry => entry.options.id === 'shortcuts')!
    const reference = (overlay.store as ReturnType<typeof createShortcutsStore>).create()
    function Reference() {
      const state = useSyncExternalStore(listener => reference.subscribe(listener), () => reference.getSnapshot())
      return createElement(Modal, { open: state.open, title: 'Shortcuts', closeLabel: 'Close shortcuts',
        shortcutModal: 'shortcuts', onClose: reference.actions.close })
    }
    render(createElement(Reference))
    const press = (repeat = false): void => {
      act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Slash', ctrlKey: true, repeat, cancelable: true })) })
    }
    press()
    expect(reference.getSnapshot().open).toBe(true)
    press(true)
    expect(reference.getSnapshot().open).toBe(true)
    press()
    expect(reference.getSnapshot().open).toBe(false)
    document.body.append(foreign)
    press()
    expect(reference.getSnapshot().open).toBe(false)
  }, 60_000)
})
