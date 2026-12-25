// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { bindSnapshotSelector, makeTranslate, stubConfigForm } from '@deepseek-ai/dsh-client-test-runtime'
import type { SettingsCredentialRemote } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { EmailNotificationsApi } from '../src/client/api.ts'
import { en } from '../src/client/locales.ts'
import {
  EmailDeliveryPanel, EmailSettingsForm, recipientsField, securityField, type EmailSettings as EmailSettingsFields,
} from '../src/client/settings-form.ts'
import { EmailSettings, type EmailSettingsProps } from '../src/client/EmailSettings.tsx'
import type { EmailDelivery } from '../src/types.ts'

afterEach(cleanup)

const VALUE: EmailSettingsFields = {
  enabled: false, host: 'smtp.example.test', port: 587, security: 'starttls', username: 'harness', passwordEnv: 'SMTP_PASSWORD',
  from: 'harness@example.test', to: ['owner@example.test'], linkBaseUrl: 'http://127.0.0.1:8080/',
}

const AT = '2026-12-24T09:00:00.000Z'
const SENT: EmailDelivery = { outcome: 'sent', kind: 'test', at: AT }
const FAILED: EmailDelivery = { outcome: 'failed', kind: 'turn', at: AT, code: 'EMAIL_SMTP_FAILED', reason: 'EAUTH: Invalid login: 535' }

type Stub = ReturnType<typeof stubConfigForm<EmailSettingsFields>>

/** A credentials Remote whose stored references the test controls. */
function credentialRemote(stored: Record<string, boolean> = {}) {
  const describe = vi.fn<SettingsCredentialRemote['describe']>(refs => Promise.resolve({
    ok: true, value: Object.fromEntries(refs.flatMap(ref => stored[ref] === undefined ? [] : [[ref, { configured: stored[ref] }]])),
  }))
  const set = vi.fn<SettingsCredentialRemote['set']>((ref) => {
    stored[ref] = true
    return Promise.resolve({ ok: true })
  })
  return { remote: { describe, set }, describe, set, stored }
}

/** A Host whose status and test answers the test scripts. */
function hostRoutes(latest: EmailDelivery | null = null) {
  const fetcher = vi.fn(async (input: string | URL): Promise<Response> => {
    const url = String(input)
    if (url === 'api/email-notifications.status') return new Response(JSON.stringify({ latest }))
    if (url === 'api/email-notifications.test') return new Response(JSON.stringify({ delivery: SENT }))
    return new Response('not found', { status: 404 })
  })
  return { fetcher, api: new EmailNotificationsApi(fetcher) }
}

function mount(scope: Stub, credentials: SettingsCredentialRemote = credentialRemote().remote, api = hostRoutes().api) {
  const form = new EmailSettingsForm(scope.scope, credentials, api), { hooks, ...actions } = form.inject()
  const props = {
    close: vi.fn(), ...actions, t: makeTranslate(en),
    useEmailForm: bindSnapshotSelector(hooks.emailForm), useEmailDelivery: bindSnapshotSelector(hooks.emailDelivery),
  } as EmailSettingsProps
  return { form, actions, hooks, rendered: render(<EmailSettings {...props} />) }
}

function ready(value: EmailSettingsFields, revision = 1, writable = true): Parameters<Stub['publish']>[0] {
  return { status: 'ready', value, base: {}, user: {}, writable, revision }
}

describe('Email results settings section', () => {
  it('starts with the Enable switch, then marks the fields that switching on requires until they are filled', async () => {
    const scope = stubConfigForm<EmailSettingsFields>()
    const { host: _host, from: _from, username: _username, linkBaseUrl: _link, ...unconfigured } = VALUE
    scope.publish(ready({ ...unconfigured, to: [] }, 3))
    const m = mount(scope)
    try {
      const { getByRole, getByLabelText, getAllByText, container } = m.rendered
      expect(getByRole('heading', { level: 2 }).textContent).toBe(en['settings.title'])
      expect(container.textContent).toContain(en['settings.intro'])
      const enable = getByRole('switch', { name: en['settings.enabled'] })
      expect(enable.getAttribute('aria-checked')).toBe('false')
      const save = getByRole('button', { name: en['settings.save'] }) as HTMLButtonElement

      fireEvent.click(enable)
      // Default recipients are optional: each conversation names its own.
      expect(m.hooks.emailForm.getSnapshot().missing).toEqual(['host', 'from'])
      expect(getAllByText(en['settings.required'])).toHaveLength(2)
      expect(getByLabelText(en['settings.host']).getAttribute('aria-invalid')).toBe('true')
      expect(save.disabled).toBe(true)
      m.actions.save()
      expect(scope.mutate).not.toHaveBeenCalled()

      fireEvent.change(getByLabelText(en['settings.host']), { target: { value: '127.0.0.1' } })
      fireEvent.change(getByLabelText(en['settings.port']), { target: { value: '25' } })
      fireEvent.change(getByLabelText(en['settings.security']), { target: { value: 'none' } })
      fireEvent.change(getByLabelText(en['settings.from']), { target: { value: 'harness@example.test' } })
      fireEvent.change(getByLabelText(en['settings.to']), { target: { value: 'owner@example.test,  team@example.test' } })
      fireEvent.change(getByLabelText(en['settings.linkBaseUrl']), { target: { value: 'https://harness.example.test/' } })
      expect(m.hooks.emailForm.getSnapshot().missing).toEqual([])
      expect(save.disabled).toBe(false)
      fireEvent.click(save)
      await vi.waitFor(() => {
        expect(scope.mutate).toHaveBeenCalledWith(expect.arrayContaining([
          { op: 'set', path: ['enabled'], value: true },
          { op: 'set', path: ['host'], value: '127.0.0.1' },
          { op: 'set', path: ['port'], value: 25 },
          { op: 'set', path: ['security'], value: 'none' },
          { op: 'set', path: ['from'], value: 'harness@example.test' },
          { op: 'set', path: ['to'], value: ['owner@example.test', 'team@example.test'] },
          { op: 'set', path: ['linkBaseUrl'], value: 'https://harness.example.test/' },
        ]), 3)
      })

      act(() => { scope.publish(ready({ ...VALUE, enabled: true }, 4)) })
      expect(enable.getAttribute('aria-checked')).toBe('true')
      // Switched off, the empty fields are no longer required.
      fireEvent.click(enable)
      fireEvent.change(getByLabelText(en['settings.host']), { target: { value: '' } })
      expect(m.hooks.emailForm.getSnapshot().missing).toEqual([])
    } finally {
      m.rendered.unmount()
      m.form.dispose()
    }
  })

  it('stores the password in the credential store after the section, and shows whether one is saved', async () => {
    const scope = stubConfigForm<EmailSettingsFields>()
    const credentials = credentialRemote()
    const m = mount(scope, credentials.remote)
    try {
      // Nothing is asked before the section names its reference, and no state is shown.
      expect(credentials.describe).not.toHaveBeenCalled()
      scope.publish(ready(VALUE, 2))
      await vi.waitFor(() => { expect(credentials.describe).toHaveBeenCalledWith(['SMTP_PASSWORD']) })
      const { getByLabelText, getByRole, queryByText } = m.rendered
      expect(m.hooks.emailForm.getSnapshot().passwordStored).toBeUndefined()
      expect(queryByText(en['settings.password.missing'])).toBeNull()
      const password = getByLabelText(en['settings.password']) as HTMLInputElement
      expect(password.type).toBe('password')
      fireEvent.change(password, { target: { value: ' smtp-secret ' } })
      fireEvent.change(getByLabelText(en['settings.passwordEnv']), { target: { value: 'CORP_SMTP_PASSWORD' } })
      scope.mutate.mockImplementationOnce(() => {
        scope.publish(ready({ ...VALUE, passwordEnv: 'CORP_SMTP_PASSWORD' }, 3))
        return Promise.resolve(true)
      })
      fireEvent.click(getByRole('button', { name: en['settings.save'] }))
      await vi.waitFor(() => { expect(m.rendered.getByText(en['settings.password.stored'])).toBeTruthy() })
      expect(scope.mutate).toHaveBeenCalledWith([{ op: 'set', path: ['passwordEnv'], value: 'CORP_SMTP_PASSWORD' }], 2)
      expect(credentials.set).toHaveBeenCalledWith('CORP_SMTP_PASSWORD', 'smtp-secret')
      expect(password.value).toBe('')
      expect(m.hooks.emailForm.getSnapshot().failed).toBe(false)
    } finally {
      m.rendered.unmount()
      m.form.dispose()
    }
  })

  it('shows a saved-password state from the store, and stores nothing while the section names no reference', async () => {
    const scope = stubConfigForm<EmailSettingsFields>()
    const { passwordEnv: _omitted, ...withoutReference } = VALUE
    scope.publish(ready(withoutReference as EmailSettingsFields))
    const credentials = credentialRemote({ SMTP_PASSWORD: false })
    const m = mount(scope, credentials.remote)
    try {
      act(() => { m.actions.edit('password', 'smtp-secret') })
      act(() => { m.actions.save() })
      await vi.waitFor(() => { expect(m.hooks.emailForm.getSnapshot().failed).toBe(true) })
      expect(credentials.set).not.toHaveBeenCalled()
      expect(credentials.describe).not.toHaveBeenCalled()
      act(() => { scope.publish(ready(VALUE, 2)) })
      await vi.waitFor(() => { expect(m.rendered.getByText(en['settings.password.missing'])).toBeTruthy() })
      expect(m.hooks.emailForm.getSnapshot().passwordStored).toBe(false)
    } finally {
      m.rendered.unmount()
      m.form.dispose()
    }
  })

  it('blocks invalid drafts, and resets an overridden field', () => {
    const scope = stubConfigForm<EmailSettingsFields>()
    scope.publish({
      status: 'ready', value: { ...VALUE, security: 'tls', port: 465 }, base: { security: 'starttls', port: 587 },
      user: { security: 'tls', port: 465 }, writable: true, revision: 1,
    })
    const m = mount(scope)
    try {
      expect(m.hooks.emailForm.getSnapshot().security.overridden).toBe(true)
      expect((m.rendered.getByLabelText(en['settings.security']) as HTMLSelectElement).value).toBe('tls')
      const [resetPort, resetSecurity] = m.rendered.getAllByRole('button', { name: en['settings.reset'] })
      fireEvent.click(resetSecurity!)
      expect(m.hooks.emailForm.getSnapshot().security).toMatchObject({ text: 'starttls', overridden: false })
      fireEvent.click(resetPort!)
      expect(m.hooks.emailForm.getSnapshot().port).toMatchObject({ text: '587', overridden: false })
      for (const [field, text] of [
        ['host', 'smtp.example.test:587'], ['port', 'soon'], ['port', '70000'], ['port', '2.5'], ['from', 'nobody'],
        ['to', 'owner@example.test nobody'], ['linkBaseUrl', 'ftp://example.test'], ['passwordEnv', 'not a ref'], ['security', 'ssl'],
      ] as const) {
        act(() => { m.actions.edit(field, text) })
        expect(m.hooks.emailForm.getSnapshot()[field].invalid, `${field}: ${text}`).toBe(true)
      }
      expect(m.rendered.getAllByText(en['settings.invalid']).length).toBeGreaterThan(0)
      act(() => { m.actions.edit('to', '') })
      expect(m.hooks.emailForm.getSnapshot().to.invalid).toBe(false)
    } finally {
      m.rendered.unmount()
      m.form.dispose()
    }
  })

  it('disables the controls while the document is read-only', () => {
    const scope = stubConfigForm<EmailSettingsFields>()
    scope.publish(ready({ ...VALUE, enabled: true }, 1, false))
    const m = mount(scope)
    try {
      expect(m.rendered.getByText(en['settings.readOnly'])).toBeTruthy()
      for (const label of [en['settings.host'], en['settings.password'], en['settings.security']]) {
        expect((m.rendered.getByLabelText(label) as HTMLInputElement).disabled).toBe(true)
      }
      const enable = m.rendered.getByRole('switch', { name: en['settings.enabled'] }) as HTMLButtonElement
      expect(enable.getAttribute('aria-checked')).toBe('true')
      expect(enable.disabled).toBe(true)
    } finally {
      m.rendered.unmount()
      m.form.dispose()
    }
  })

  it('shows the latest delivery when opened and sends a test email with the saved settings', async () => {
    const scope = stubConfigForm<EmailSettingsFields>()
    scope.publish(ready(VALUE))
    const host = hostRoutes(FAILED)
    const m = mount(scope, credentialRemote().remote, host.api)
    try {
      const { getByRole, getByText } = m.rendered
      await vi.waitFor(() => { expect(getByText(en['failure.EMAIL_SMTP_FAILED'], { exact: false })).toBeTruthy() })
      const time = new Date(AT).toLocaleString()
      expect(getByText(`The last result email failed at ${time}. ${en['failure.EMAIL_SMTP_FAILED']}`)).toBeTruthy()
      expect(getByText(FAILED.outcome === 'failed' ? FAILED.reason : '')).toBeTruthy()

      const test = getByRole('button', { name: en['test.send'] }) as HTMLButtonElement
      // The test uses the saved settings, so it waits for a pending edit to be saved or discarded.
      act(() => { m.actions.edit('host', 'smtp.other.test') })
      expect(test.disabled).toBe(true)
      act(() => { m.actions.discard() })
      expect(test.disabled).toBe(false)
      fireEvent.click(test)
      expect(getByRole('button', { name: en['test.sending'] })).toBeTruthy()
      await vi.waitFor(() => { expect(getByText(`The test email was sent at ${time}.`)).toBeTruthy() })
      expect(host.fetcher).toHaveBeenCalledWith('api/email-notifications.test', { method: 'POST' })
    } finally {
      m.rendered.unmount()
      m.form.dispose()
    }
  })

  it('reports an unreadable or unanswered delivery and shows nothing before the first email', async () => {
    const scope = stubConfigForm<EmailSettingsFields>()
    scope.publish(ready(VALUE))
    const host = hostRoutes()
    host.fetcher.mockRejectedValueOnce(new TypeError('offline'))
    const m = mount(scope, credentialRemote().remote, host.api)
    try {
      const { getByText, getByRole } = m.rendered
      expect(getByText(en['delivery.loading'])).toBeTruthy()
      await vi.waitFor(() => { expect(getByText(en['delivery.unavailable'])).toBeTruthy() })
      host.fetcher.mockResolvedValueOnce(new Response('down', { status: 503 }))
      act(() => { m.actions.refreshDelivery() })
      await vi.waitFor(() => { expect(host.fetcher).toHaveBeenCalledTimes(2) })
      act(() => { m.actions.refreshDelivery() })
      await vi.waitFor(() => { expect(getByText(en['delivery.none'])).toBeTruthy() })

      for (const answer of [() => Promise.resolve(new Response('down', { status: 503 })), () => Promise.reject(new TypeError('offline'))]) {
        host.fetcher.mockImplementationOnce(answer)
        fireEvent.click(getByRole('button', { name: en['test.send'] }))
        await vi.waitFor(() => { expect(getByText(en['delivery.unavailable'])).toBeTruthy() })
        expect(getByRole('button', { name: en['test.send'] })).toBeTruthy()
        act(() => { m.actions.refreshDelivery() })
        await vi.waitFor(() => { expect(getByText(en['delivery.none'])).toBeTruthy() })
      }
    } finally {
      m.rendered.unmount()
      m.form.dispose()
    }
  })

  it('hides the delivery panel while the Host does not serve the row', () => {
    const scope = stubConfigForm<EmailSettingsFields>()
    const m = mount(scope)
    try {
      expect(m.rendered.getByText(en['settings.unavailable'])).toBeTruthy()
      expect(m.rendered.queryByRole('button', { name: en['test.send'] })).toBeNull()
    } finally {
      m.rendered.unmount()
      m.form.dispose()
    }
  })
})

describe('delivery panel', () => {
  it('keeps a test outcome over an older status read, ignores a second test in flight, and stops publishing on dispose', async () => {
    const status = Promise.withResolvers<Response>()
    const test = Promise.withResolvers<Response>()
    const fetcher = vi.fn((input: string | URL): Promise<Response> => String(input) === 'api/email-notifications.status' ? status.promise : test.promise)
    const panel = new EmailDeliveryPanel(new EmailNotificationsApi(fetcher))
    const reading = panel.refresh()
    const testing = panel.test()
    void panel.test()
    expect(fetcher).toHaveBeenCalledTimes(2)
    test.resolve(new Response(JSON.stringify({ delivery: SENT })))
    await testing
    status.resolve(new Response(JSON.stringify({ latest: FAILED })))
    await reading
    expect(panel.store.getSnapshot()).toEqual({ view: { status: 'ready', latest: SENT }, sending: false })

    const late = Promise.withResolvers<Response>()
    fetcher.mockReturnValueOnce(late.promise)
    const after = panel.test()
    panel.dispose()
    late.resolve(new Response(JSON.stringify({ delivery: FAILED })))
    await after
    expect(panel.store.getSnapshot().view).toEqual({ status: 'ready', latest: SENT })
    await panel.test()
    await panel.refresh()
    expect(fetcher).toHaveBeenCalledTimes(4)
  })

  it('reads the recipients and the connection security', () => {
    const to = recipientsField()
    expect(to.format(['a@b.test', 1, 'c@d.test'])).toBe('a@b.test, c@d.test')
    expect(to.format('a@b.test')).toBe('')
    expect(to.parse('  ')).toEqual({ kind: 'clear' })
    expect(to.parse('a@b.test c@d.test,e@f.test')).toEqual({ kind: 'set', value: ['a@b.test', 'c@d.test', 'e@f.test'] })
    expect(to.parse('a@b.test, nobody')).toBeUndefined()
    expect(to.parse('a@b.test\na@b.test')).toEqual({ kind: 'set', value: ['a@b.test'] })
    const security = securityField()
    expect(security.format('tls')).toBe('tls')
    expect(security.format(3)).toBe('')
    expect(security.parse('none')).toEqual({ kind: 'set', value: 'none' })
    expect(security.parse('ssl')).toBeUndefined()
  })
})
