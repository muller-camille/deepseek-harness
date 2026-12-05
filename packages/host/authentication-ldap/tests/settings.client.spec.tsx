// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { bindSnapshotSelector, makeTranslate, stubConfigForm } from '@deepseek-ai/dsh-client-test-runtime'
import { en } from '../src/client/locales.ts'
import {
  allowedUsersField, LdapSettingsForm, type LdapCredentialRemote, type LdapSettings as LdapSettingsFields,
} from '../src/client/settings-form.ts'
import { LdapSettings, type LdapSettingsProps } from '../src/client/LdapSettings.tsx'

afterEach(cleanup)

const VALUE: LdapSettingsFields = {
  enabled: false, url: 'ldap://dir.corp:389', startTls: false, bindDn: 'cn=dsh,dc=corp', bindPasswordEnv: 'LDAP_BIND_PASSWORD',
  baseDn: 'dc=corp', userFilter: '(uid={username})', allowedUsers: ['alice', 'bob'], timeoutMs: 10000,
}

type Described = Awaited<ReturnType<LdapCredentialRemote['describe']>>

/** A credentials Remote whose stored references the test controls. */
function credentialRemote(stored: Record<string, { configured: boolean; writable: boolean }> = {}) {
  const describe = vi.fn<LdapCredentialRemote['describe']>(refs => Promise.resolve({
    ok: true, value: Object.fromEntries(refs.flatMap(ref => stored[ref] === undefined ? [] : [[ref, stored[ref]]])),
  }))
  const set = vi.fn<LdapCredentialRemote['set']>((ref) => {
    stored[ref] = { configured: true, writable: true }
    return Promise.resolve({ ok: true })
  })
  return { remote: { describe, set }, describe, set, stored }
}

function mount(
  scope: ReturnType<typeof stubConfigForm<LdapSettingsFields>>,
  credentials: LdapCredentialRemote = credentialRemote().remote,
) {
  const form = new LdapSettingsForm(scope.scope, credentials), { hooks, ...actions } = form.inject()
  const props = { close: vi.fn(), ...actions, useLdapForm: bindSnapshotSelector(hooks.ldapForm), t: makeTranslate(en) } as LdapSettingsProps
  return { form, actions, hooks, rendered: render(<LdapSettings {...props} />) }
}

function ready(value: LdapSettingsFields, revision = 1, writable = true): Parameters<ReturnType<typeof stubConfigForm<LdapSettingsFields>>['publish']>[0] {
  return { status: 'ready', value, base: {}, user: {}, writable, revision }
}

describe('LDAP sign-in settings section', () => {
  it('starts with the Enable switch, then marks the fields that switching on requires until they are filled', async () => {
    const scope = stubConfigForm<LdapSettingsFields>()
    const { url: _url, bindDn: _bindDn, baseDn: _baseDn, ...unconfigured } = VALUE
    scope.publish(ready({ ...unconfigured, allowedUsers: [] }, 3))
    const m = mount(scope)
    try {
      const { getByRole, getByLabelText, getAllByText, container } = m.rendered
      expect(getByRole('heading', { level: 2 }).textContent).toBe(en['settings.title'])
      expect(container.textContent).toContain(en['settings.intro'])
      const switches = m.rendered.getAllByRole('switch')
      expect(switches[0]?.getAttribute('aria-label') ?? switches[0]?.textContent).toBe(en['settings.enabled'])
      expect(switches[0]?.getAttribute('aria-checked')).toBe('false')
      const save = getByRole('button', { name: en['settings.save'] })

      fireEvent.click(switches[0]!)
      expect(m.hooks.ldapForm.getSnapshot().missing).toEqual(['url', 'bindDn', 'baseDn'])
      expect(getAllByText(en['settings.required'])).toHaveLength(3)
      expect(getByLabelText(en['settings.url']).getAttribute('aria-invalid')).toBe('true')
      expect((save as HTMLButtonElement).disabled).toBe(true)
      m.actions.save()
      expect(scope.mutate).not.toHaveBeenCalled()

      fireEvent.change(getByLabelText(en['settings.url']), { target: { value: 'ldaps://dir.corp' } })
      fireEvent.change(getByLabelText(en['settings.bindDn']), { target: { value: 'cn=dsh,dc=corp' } })
      fireEvent.change(getByLabelText(en['settings.baseDn']), { target: { value: 'dc=corp' } })
      fireEvent.change(getByLabelText(en['settings.allowedUsers']), { target: { value: 'alice,  carol Dave' } })
      expect(m.hooks.ldapForm.getSnapshot().missing).toEqual([])
      expect((save as HTMLButtonElement).disabled).toBe(false)
      fireEvent.click(save)
      await vi.waitFor(() => {
        expect(scope.mutate).toHaveBeenCalledWith(expect.arrayContaining([
          { op: 'set', path: ['enabled'], value: true },
          { op: 'set', path: ['url'], value: 'ldaps://dir.corp' },
          { op: 'set', path: ['bindDn'], value: 'cn=dsh,dc=corp' },
          { op: 'set', path: ['baseDn'], value: 'dc=corp' },
          { op: 'set', path: ['allowedUsers'], value: ['alice', 'carol', 'Dave'] },
        ]), 3)
      })

      act(() => { scope.publish(ready({ ...VALUE, enabled: true, url: 'ldaps://dir.corp', allowedUsers: ['alice', 'carol', 'Dave'] }, 4)) })
      expect(switches[0]?.getAttribute('aria-checked')).toBe('true')
      // Switched off, the empty fields are no longer required.
      fireEvent.click(switches[0]!)
      fireEvent.change(getByLabelText(en['settings.url']), { target: { value: '' } })
      expect(m.hooks.ldapForm.getSnapshot().missing).toEqual([])
    } finally {
      m.rendered.unmount()
      m.form.dispose()
    }
  })

  it('stores the service account password in the credential store after the section, and shows whether one is saved', async () => {
    const scope = stubConfigForm<LdapSettingsFields>()
    const credentials = credentialRemote()
    const m = mount(scope, credentials.remote)
    try {
      // Nothing is asked before the section names its reference.
      expect(credentials.describe).not.toHaveBeenCalled()
      scope.publish(ready(VALUE, 2))
      await vi.waitFor(() => { expect(credentials.describe).toHaveBeenCalledWith(['LDAP_BIND_PASSWORD']) })
      const { getByLabelText, getByRole, getByText } = m.rendered
      expect(getByText(en['settings.bindPassword.missing'])).toBeTruthy()
      const password = getByLabelText(en['settings.bindPassword']) as HTMLInputElement
      expect(password.type).toBe('password')
      fireEvent.change(password, { target: { value: ' service-secret ' } })
      fireEvent.change(getByLabelText(en['settings.bindPasswordEnv']), { target: { value: 'CORP_LDAP_PASSWORD' } })
      scope.mutate.mockImplementationOnce(() => {
        scope.publish(ready({ ...VALUE, bindPasswordEnv: 'CORP_LDAP_PASSWORD' }, 3))
        return Promise.resolve(true)
      })
      fireEvent.click(getByRole('button', { name: en['settings.save'] }))
      await vi.waitFor(() => { expect(getByText(en['settings.bindPassword.stored'])).toBeTruthy() })
      expect(scope.mutate).toHaveBeenCalledWith([{ op: 'set', path: ['bindPasswordEnv'], value: 'CORP_LDAP_PASSWORD' }], 2)
      expect(credentials.set).toHaveBeenCalledWith('CORP_LDAP_PASSWORD', 'service-secret')
      expect(password.value).toBe('')
      expect(m.hooks.ldapForm.getSnapshot().failed).toBe(false)
    } finally {
      m.rendered.unmount()
      m.form.dispose()
    }
  })

  it('reports a failed save when the credential store refuses the password', async () => {
    const scope = stubConfigForm<LdapSettingsFields>()
    scope.publish(ready(VALUE))
    const credentials = credentialRemote()
    credentials.set.mockResolvedValueOnce({ ok: false })
    const m = mount(scope, credentials.remote)
    try {
      act(() => { m.actions.edit('bindPassword', 'service-secret') })
      act(() => { m.actions.save() })
      await vi.waitFor(() => { expect(m.hooks.ldapForm.getSnapshot().failed).toBe(true) })
      expect(m.rendered.getByText(en['settings.saveFailed'])).toBeTruthy()
    } finally {
      m.rendered.unmount()
      m.form.dispose()
    }
  })

  it('stores no password while the section names no reference', async () => {
    const scope = stubConfigForm<LdapSettingsFields>()
    const { bindPasswordEnv: _omitted, ...withoutReference } = VALUE
    scope.publish(ready(withoutReference as LdapSettingsFields))
    const credentials = credentialRemote()
    const m = mount(scope, credentials.remote)
    try {
      act(() => { m.actions.edit('bindPassword', 'service-secret') })
      act(() => { m.actions.save() })
      await vi.waitFor(() => { expect(m.hooks.ldapForm.getSnapshot().failed).toBe(true) })
      expect(credentials.set).not.toHaveBeenCalled()
      expect(credentials.describe).not.toHaveBeenCalled()
    } finally {
      m.rendered.unmount()
      m.form.dispose()
    }
  })

  it('disables the password control while the store refuses writes, and keeps the last answer when a read is refused', async () => {
    const scope = stubConfigForm<LdapSettingsFields>()
    scope.publish(ready(VALUE))
    const credentials = credentialRemote({ LDAP_BIND_PASSWORD: { configured: true, writable: false } })
    const m = mount(scope, credentials.remote)
    try {
      await vi.waitFor(() => { expect(m.rendered.getByText(en['settings.bindPassword.stored'])).toBeTruthy() })
      expect((m.rendered.getByLabelText(en['settings.bindPassword']) as HTMLInputElement).disabled).toBe(true)
      credentials.describe.mockResolvedValueOnce({ ok: false })
      m.form.refreshCredential('LDAP_BIND_PASSWORD')
      await vi.waitFor(() => { expect(credentials.describe).toHaveBeenCalledTimes(2) })
      expect(m.hooks.ldapForm.getSnapshot().password).toEqual({ configured: true, writable: false })
    } finally {
      m.rendered.unmount()
      m.form.dispose()
    }
  })

  it('re-reads only its own reference and publishes only the latest read while the section is mounted', async () => {
    const scope = stubConfigForm<LdapSettingsFields>()
    scope.publish(ready(VALUE))
    const credentials = credentialRemote()
    const form = new LdapSettingsForm(scope.scope, credentials.remote)
    const { hooks } = form.inject()
    await vi.waitFor(() => { expect(credentials.describe).toHaveBeenCalledTimes(1) })
    form.refreshCredential('OTHER_REF')
    // An unrelated section change does not re-read the unchanged reference.
    scope.publish({ revision: 2 })
    expect(credentials.describe).toHaveBeenCalledTimes(1)

    const late = Promise.withResolvers<Described>()
    credentials.describe.mockReturnValueOnce(late.promise)
    form.refreshCredential('LDAP_BIND_PASSWORD')
    credentials.stored.LDAP_BIND_PASSWORD = { configured: true, writable: true }
    form.refreshCredential('LDAP_BIND_PASSWORD')
    await vi.waitFor(() => { expect(hooks.ldapForm.getSnapshot().password.configured).toBe(true) })
    late.resolve({ ok: true, value: { LDAP_BIND_PASSWORD: { configured: false, writable: true } } })
    await Promise.resolve()
    expect(hooks.ldapForm.getSnapshot().password.configured).toBe(true)

    const afterDispose = Promise.withResolvers<Described>()
    credentials.describe.mockReturnValueOnce(afterDispose.promise)
    form.refreshCredential('LDAP_BIND_PASSWORD')
    form.dispose()
    afterDispose.resolve({ ok: true, value: {} })
    await Promise.resolve()
    expect(hooks.ldapForm.getSnapshot().password.configured).toBe(true)
    expect(scope.listenerCount()).toBe(0)
  })

  it('disables the controls while the document is read-only', () => {
    const scope = stubConfigForm<LdapSettingsFields>()
    scope.publish(ready({ ...VALUE, enabled: true, startTls: true }, 1, false))
    const m = mount(scope)
    try {
      expect(m.rendered.getByText(en['settings.readOnly'])).toBeTruthy()
      expect((m.rendered.getByLabelText(en['settings.baseDn']) as HTMLInputElement).disabled).toBe(true)
      expect((m.rendered.getByLabelText(en['settings.bindPassword']) as HTMLInputElement).disabled).toBe(true)
      for (const name of [en['settings.enabled'], en['settings.startTls']]) {
        const control = m.rendered.getByRole('switch', { name })
        expect(control.getAttribute('aria-checked')).toBe('true')
        expect((control as HTMLButtonElement).disabled).toBe(true)
      }
    } finally {
      m.rendered.unmount()
      m.form.dispose()
    }
  })

  it('blocks invalid drafts and resets an overridden field', () => {
    const scope = stubConfigForm<LdapSettingsFields>()
    scope.publish({ status: 'ready', value: VALUE, base: { userFilter: '(uid={username})' }, user: { userFilter: '(mail={username})' }, writable: true, revision: 1 })
    const m = mount(scope)
    try {
      expect(m.hooks.ldapForm.getSnapshot().userFilter.overridden).toBe(true)
      fireEvent.click(m.rendered.getByRole('button', { name: en['settings.reset'] }))
      expect(m.hooks.ldapForm.getSnapshot().userFilter.overridden).toBe(false)
      for (const [field, text] of [['url', 'http://x'], ['userFilter', 'uid=x'], ['bindPasswordEnv', 'not a ref'], ['timeoutMs', 'soon']] as const) {
        act(() => { m.actions.edit(field, text) })
        expect(m.hooks.ldapForm.getSnapshot()[field].invalid).toBe(true)
      }
      expect(m.rendered.getAllByText(en['settings.invalid']).length).toBeGreaterThan(0)
      act(() => { m.actions.edit('url', '') })
      expect(m.hooks.ldapForm.getSnapshot().url.invalid).toBe(false)
    } finally {
      m.rendered.unmount()
      m.form.dispose()
    }
  })

  it('reads the allowed users as a comma- or space-separated list', () => {
    const field = allowedUsersField()
    expect(field.format(['a', 1, 'b'])).toBe('a, b')
    expect(field.format('a')).toBe('')
    expect(field.parse('  ')).toEqual({ kind: 'clear' })
    expect(field.parse('a b,c')).toEqual({ kind: 'set', value: ['a', 'b', 'c'] })
  })
})
