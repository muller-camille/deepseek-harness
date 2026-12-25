// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { bindSnapshotSelector, makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import { SessionId } from '@deepseek-ai/dsh-session'
import { en } from '../src/client/locales.ts'
import { parseRecipients, RecipientsDialog } from '../src/client/recipients.ts'
import { RecipientsDialogView, type RecipientsDialogInjected, type RecipientsDialogProps } from '../src/client/RecipientsDialog.tsx'

afterEach(cleanup)

const SID = SessionId('session-dialog')

function mount(save: RecipientsDialogInjected['save'] = vi.fn(() => Promise.resolve(true))) {
  const dialog = new RecipientsDialog()
  const close = vi.fn(() => { dialog.close() })
  const props = {
    close, save, useEmailRecipients: bindSnapshotSelector(dialog.store), t: makeTranslate(en),
  } as RecipientsDialogProps
  const rendered = render(<RecipientsDialogView {...props} />)
  const field = (): HTMLTextAreaElement => rendered.getByLabelText(en['dialog.recipients']) as HTMLTextAreaElement
  const button = (name: string): HTMLButtonElement => rendered.getByRole('button', { name }) as HTMLButtonElement
  return { dialog, close, save, rendered, field, button }
}

describe('recipients dialog', () => {
  it('starts from the given addresses, one per line, and saves the edited list', async () => {
    const m = mount()
    expect(m.rendered.queryByRole('dialog')).toBeNull()
    act(() => { m.dialog.open({ sessionId: SID, subscribed: false, recipients: ['owner@example.test', 'team@example.test'] }) })
    expect(m.rendered.getByRole('dialog', { name: en['dialog.title'] })).toBeTruthy()
    expect(m.rendered.getByText(en['dialog.description'])).toBeTruthy()
    expect(m.field().value).toBe('owner@example.test\nteam@example.test')
    expect(m.rendered.getByText(en['dialog.hint'])).toBeTruthy()
    fireEvent.change(m.field(), { target: { value: 'lead@example.test,  owner@example.test\n\nlead@example.test' } })
    fireEvent.click(m.button(en['dialog.save']))
    expect(m.save).toHaveBeenCalledWith(SID, ['lead@example.test', 'owner@example.test'])
    expect(m.button(en['dialog.saving']).disabled).toBe(true)
    expect(m.field().disabled).toBe(true)
    // The plugin closes the dialog once the Host accepts the list.
    act(() => { m.dialog.close() })
    await vi.waitFor(() => { expect(m.rendered.queryByRole('dialog')).toBeNull() })
  })

  it('blocks an empty list and entries that are not addresses', () => {
    const m = mount()
    act(() => { m.dialog.open({ sessionId: SID, subscribed: true, recipients: [] }) })
    expect(m.rendered.getByRole('dialog', { name: en['dialog.changeTitle'] })).toBeTruthy()
    expect(m.rendered.getByText(en['dialog.empty'])).toBeTruthy()
    expect(m.button(en['dialog.save']).disabled).toBe(true)
    fireEvent.change(m.field(), { target: { value: 'owner@example.test, nobody, also wrong' } })
    expect(m.rendered.getByText('Not an email address: nobody, also, wrong')).toBeTruthy()
    expect(m.field().getAttribute('aria-invalid')).toBe('true')
    expect(m.button(en['dialog.save']).disabled).toBe(true)
    fireEvent.click(m.button(en['dialog.save']))
    expect(m.save).not.toHaveBeenCalled()
    fireEvent.change(m.field(), { target: { value: 'owner@example.test' } })
    expect(m.field().getAttribute('aria-invalid')).toBeNull()
    expect(m.button(en['dialog.save']).disabled).toBe(false)
  })

  it('reports a refused save and keeps the draft, and cancels without saving', async () => {
    const save = vi.fn<RecipientsDialogInjected['save']>(() => Promise.resolve(false))
    const m = mount(save)
    act(() => { m.dialog.open({ sessionId: SID, subscribed: false, recipients: ['owner@example.test'] }) })
    fireEvent.click(m.button(en['dialog.save']))
    await vi.waitFor(() => { expect(m.rendered.getByRole('alert').textContent).toBe(en['dialog.failed']) })
    expect(m.field().value).toBe('owner@example.test')
    expect(m.button(en['dialog.save']).disabled).toBe(false)
    // Editing clears the failure.
    fireEvent.change(m.field(), { target: { value: 'owner@example.test ' } })
    expect(m.rendered.queryByRole('alert')).toBeNull()

    const pending = Promise.withResolvers<boolean>()
    save.mockReturnValueOnce(pending.promise)
    fireEvent.click(m.button(en['dialog.save']))
    // Cancel and Escape wait while a save is crossing the wire.
    fireEvent.click(m.button(en['dialog.cancel']))
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(m.close).not.toHaveBeenCalled()
    await act(async () => { pending.resolve(false); await pending.promise })
    fireEvent.click(m.button(en['dialog.cancel']))
    expect(m.close).toHaveBeenCalledOnce()
    expect(m.rendered.queryByRole('dialog')).toBeNull()
  })

  it('reads typed lists', () => {
    expect(parseRecipients(' a@b.test,c@d.test\n e@f.test a@b.test ')).toEqual({ addresses: ['a@b.test', 'c@d.test', 'e@f.test'], invalid: [] })
    expect(parseRecipients('a@b.test x <y@z.test>')).toEqual({ addresses: ['a@b.test'], invalid: ['x', '<y@z.test>'] })
    expect(parseRecipients('')).toEqual({ addresses: [], invalid: [] })
  })
})
