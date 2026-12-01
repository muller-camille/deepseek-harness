/** Staged LDAP sign-in settings over the plugin row's configuration form. */

import type { SnapshotStore } from '@deepseek-ai/dsh-client-store'
import {
  SettingsFormModel, settingsNumberField, settingsTextField, type SettingsFieldSpec, type SettingsFieldState,
  type SettingsFormActions, type SettingsFormScope, type SettingsFormShell,
} from '@deepseek-ai/dsh-client-ui-primitives/client'

/** The volatile fields of the plugin's Config. */
export interface LdapSettings {
  url: string
  startTls: boolean
  bindDn: string
  bindPasswordEnv: string
  baseDn: string
  userFilter: string
  allowedUsers: string[]
  timeoutMs: number
}

/** Input fields in the order the page shows them. */
export const LDAP_INPUT_FIELDS = ['url', 'bindDn', 'bindPasswordEnv', 'baseDn', 'userFilter', 'allowedUsers', 'timeoutMs'] as const

/** One input field's name. */
export type LdapInputField = typeof LDAP_INPUT_FIELDS[number]

/** Current drafts and the shared form status. */
export interface LdapFormState extends SettingsFormShell, Record<LdapInputField | 'startTls', SettingsFieldState> {}

/** Registration-side form observable and edit callbacks. */
export interface LdapSettingsInjected extends SettingsFormActions {
  hooks: { ldapForm: SnapshotStore<LdapFormState> }
}

function patternField(field: string, pattern: RegExp): SettingsFieldSpec {
  const text = settingsTextField(field)
  return { ...text, parse: value => value.trim() === '' || pattern.test(value.trim()) ? text.parse(value) : undefined }
}

/**
 * The allowed-users field: a comma- or whitespace-separated list. An empty draft clears the field.
 * @returns the field's conversion spec.
 */
export function allowedUsersField(): SettingsFieldSpec {
  return {
    field: 'allowedUsers',
    format: value => Array.isArray(value) ? value.filter(item => typeof item === 'string').join(', ') : '',
    parse: (text) => {
      const users = text.split(/[\s,]+/u).filter(user => user !== '')
      return users.length === 0 ? { kind: 'clear' } : { kind: 'set', value: users }
    },
  }
}

/** Stages the row's settings until the reader saves them. */
export class LdapSettingsForm {
  private readonly form: SettingsFormModel<LdapSettings>
  private readonly state: SnapshotStore<LdapFormState>

  /** @param scope - Host-backed configuration form of the plugin row. */
  constructor(scope: SettingsFormScope<LdapSettings>) {
    this.form = new SettingsFormModel(scope, [
      patternField('url', /^ldaps?:\/\/[^\s/?#]+\/?$/u),
      settingsTextField('bindDn'),
      patternField('bindPasswordEnv', /^[A-Za-z_][A-Za-z0-9_]*$/u),
      settingsTextField('baseDn'),
      patternField('userFilter', /^\(.*\{username\}.*\)$/u),
      allowedUsersField(),
      settingsNumberField('timeoutMs'),
      {
        field: 'startTls',
        format: value => value === true ? 'true' : 'false',
        parse: text => ({ kind: 'set', value: text === 'true' }),
      },
    ])
    this.state = this.form.bind(() => ({
      ...this.form.shell(),
      ...Object.fromEntries(LDAP_INPUT_FIELDS.map(field => [field, this.form.field(field)])) as Record<LdapInputField, SettingsFieldState>,
      startTls: this.form.field('startTls'),
    }))
  }

  /**
   * Build the registration face for the row page.
   * @returns draft observable and shared edit and save actions.
   */
  inject(): LdapSettingsInjected { return { hooks: { ldapForm: this.state }, ...this.form.actions() } }

  /** Release the accepted-value subscription. */
  dispose(): void { this.form.dispose() }
}
