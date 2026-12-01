// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { bindSnapshotSelector, makeTranslate, stubConfigForm } from '@deepseek-ai/dsh-client-test-runtime'
import { en } from '../src/client/locales.ts'
import { allowedUsersField, LdapSettingsForm, type LdapSettings as LdapSettingsFields } from '../src/client/settings-form.ts'
import { LdapSettings, type LdapSettingsProps } from '../src/client/LdapSettings.tsx'

afterEach(cleanup)

const VALUE: LdapSettingsFields = {
  url: 'ldap://dir.corp:389', startTls: false, bindDn: 'cn=dsh,dc=corp', bindPasswordEnv: 'LDAP_BIND_PASSWORD', baseDn: 'dc=corp',
  userFilter: '(uid={username})', allowedUsers: ['alice', 'bob'], timeoutMs: 10000,
}

function mount(scope: ReturnType<typeof stubConfigForm<LdapSettingsFields>>, view: 'page' | 'summary' = 'page') {
  const form = new LdapSettingsForm(scope.scope), { hooks, ...actions } = form.inject()
  const props = { view, ...actions, useLdapForm: bindSnapshotSelector(hooks.ldapForm), t: makeTranslate(en) } as LdapSettingsProps
  return { form, actions, hooks, rendered: render(<LdapSettings {...props} />) }
}

describe('LDAP settings page', () => {
  it('counts the allowed users in the summary view', () => {
    const scope = stubConfigForm<LdapSettingsFields>()
    scope.publish({ status: 'ready', value: VALUE, base: {}, user: {}, writable: true, revision: 1 })
    const m = mount(scope, 'summary')
    expect(m.rendered.container.textContent).toBe('2 allowed users')
    m.form.dispose()
  })

  it('shows every field and saves edited users, URL, and StartTLS in one write', async () => {
    const scope = stubConfigForm<LdapSettingsFields>()
    scope.publish({ status: 'ready', value: VALUE, base: {}, user: {}, writable: true, revision: 4 })
    const m = mount(scope)
    try {
      const users = m.rendered.getByLabelText(en['settings.allowedUsers']) as HTMLInputElement
      expect(users.value).toBe('alice, bob')
      expect(m.rendered.getByText(en['settings.userFilter.hint'].replace('{username}', '{username}'))).toBeTruthy()
      fireEvent.change(users, { target: { value: 'alice,  carol Dave' } })
      fireEvent.change(m.rendered.getByLabelText(en['settings.url']), { target: { value: 'ldaps://dir.corp:636' } })
      const startTls = m.rendered.getByRole('switch', { name: en['settings.startTls'] })
      fireEvent.click(startTls)
      fireEvent.click(startTls)
      expect(startTls.getAttribute('aria-checked')).toBe('false')
      fireEvent.click(startTls)
      fireEvent.click(m.rendered.getByRole('button', { name: en['settings.save'] }))
      await vi.waitFor(() => {
        expect(scope.mutate).toHaveBeenCalledWith(expect.arrayContaining([
          { op: 'set', path: ['allowedUsers'], value: ['alice', 'carol', 'Dave'] },
          { op: 'set', path: ['url'], value: 'ldaps://dir.corp:636' },
          { op: 'set', path: ['startTls'], value: true },
        ]), 4)
      })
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
      act(() => { m.actions.edit('url', '') })
      expect(m.hooks.ldapForm.getSnapshot().url.invalid).toBe(false)
    } finally {
      m.rendered.unmount()
      m.form.dispose()
    }
  })

  it('disables the controls while the document is read-only', () => {
    const scope = stubConfigForm<LdapSettingsFields>()
    scope.publish({ status: 'ready', value: { ...VALUE, startTls: true }, base: {}, user: {}, writable: false, revision: 1 })
    const m = mount(scope)
    expect((m.rendered.getByLabelText(en['settings.baseDn']) as HTMLInputElement).disabled).toBe(true)
    expect(m.rendered.getByRole('switch', { name: en['settings.startTls'] }).getAttribute('aria-checked')).toBe('true')
    m.form.dispose()
  })

  it('reads the allowed users as a comma- or space-separated list', () => {
    const field = allowedUsersField()
    expect(field.format(['a', 1, 'b'])).toBe('a, b')
    expect(field.format('a')).toBe('')
    expect(field.parse('  ')).toEqual({ kind: 'clear' })
    expect(field.parse('a b,c')).toEqual({ kind: 'set', value: ['a', 'b', 'c'] })
  })
})
