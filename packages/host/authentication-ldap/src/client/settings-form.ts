/** Staged LDAP sign-in settings over the plugin row's configuration form, and the service account's stored password. */

import { createSnapshotStore, type SnapshotStore } from '@deepseek-ai/dsh-client-store'
import {
  SettingsFormModel, settingsNumberField, settingsTextField, type SettingsFieldSpec, type SettingsFieldState,
  type SettingsFormActions, type SettingsFormScope, type SettingsFormShell,
} from '@deepseek-ai/dsh-client-ui-primitives/client'

/** The volatile fields of the plugin's Config. */
export interface LdapSettings {
  enabled: boolean
  url?: string
  startTls: boolean
  bindDn?: string
  bindPasswordEnv: string
  baseDn?: string
  userFilter: string
  allowedUsers: string[]
  timeoutMs: number
}

/** Text input fields in the order the section shows them. */
export const LDAP_INPUT_FIELDS = ['url', 'bindDn', 'bindPasswordEnv', 'baseDn', 'userFilter', 'allowedUsers', 'timeoutMs'] as const

/** One text input field's name. */
export type LdapInputField = typeof LDAP_INPUT_FIELDS[number]

/** The fields the Host requires before sign-in can be switched on. */
export const LDAP_REQUIRED_FIELDS = ['url', 'bindDn', 'baseDn'] as const

/** One field that switching sign-in on requires. */
export type LdapRequiredField = typeof LDAP_REQUIRED_FIELDS[number]

/** The switch fields. */
export type LdapSwitchField = 'enabled' | 'startTls'

/** What the Host reports for the credential reference that holds the service account's password. */
export interface BindPasswordState {
  /** Whether a value is stored under the reference. */
  configured: boolean
  /** Whether the credential store accepts a write under the reference. */
  writable: boolean
}

/** Current drafts, the shared form status, and the stored password's state. */
export interface LdapFormState extends SettingsFormShell, Record<LdapInputField | LdapSwitchField | 'bindPassword', SettingsFieldState> {
  /** Required fields that are empty while the staged policy switches sign-in on; any blocks the save. */
  missing: readonly LdapRequiredField[]
  /** The stored password's state. */
  password: BindPasswordState
}

/** Registration-side form observable and edit callbacks. */
export interface LdapSettingsInjected extends SettingsFormActions {
  hooks: { ldapForm: SnapshotStore<LdapFormState> }
}

/** The credentials Remote calls the password control makes; values travel to the Host only. */
export interface LdapCredentialRemote {
  /**
   * Describe stored references.
   * @param refs - reference names.
   * @returns per reference whether a value is stored and whether a write is accepted, or a refusal.
   */
  describe(refs: string[]): Promise<
    | { readonly ok: true; readonly value: Readonly<Record<string, Readonly<BindPasswordState> | undefined>> }
    | { readonly ok: false }
  >
  /**
   * Store one value.
   * @param ref - reference name.
   * @param value - non-empty secret.
   * @returns whether the Host accepted the write.
   */
  set(ref: string, value: string): Promise<{ readonly ok: boolean }>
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

function patternField(field: string, pattern: RegExp): SettingsFieldSpec {
  const text = settingsTextField(field)
  return { ...text, parse: value => value.trim() === '' || pattern.test(value.trim()) ? text.parse(value) : undefined }
}

function switchField(field: LdapSwitchField): SettingsFieldSpec {
  return {
    field,
    format: value => value === true ? 'true' : 'false',
    parse: text => ({ kind: 'set', value: text === 'true' }),
  }
}

/**
 * The stored password's state for the reference the section's saved settings name. Only the latest read publishes,
 * and only while the reference it asked about is still current.
 */
class BindPasswordCredential {
  readonly store: SnapshotStore<BindPasswordState> = createSnapshotStore<BindPasswordState>({ configured: false, writable: true })
  private asked: string | undefined
  private sequence = 0
  private disposed = false

  constructor(private readonly remote: LdapCredentialRemote, private readonly reference: () => string | undefined) {}

  /**
   * Read the current reference when it differs from the last one asked about, or when `force` is set.
   * @param force - read even if the reference is unchanged.
   * @returns whether a value is stored, or undefined when the read was refused, superseded, or had no reference.
   */
  async refresh(force = false): Promise<boolean | undefined> {
    const ref = this.reference()
    if (ref === undefined || (!force && ref === this.asked)) return undefined
    this.asked = ref
    const sequence = ++this.sequence
    const response = await this.remote.describe([ref])
    if (this.disposed || sequence !== this.sequence || !response.ok) return undefined
    // An unknown reference stays writable, so the Host rather than the page decides whether a write is refused.
    const view = response.value[ref]
    this.store.set({ configured: view?.configured ?? false, writable: view?.writable ?? true })
    return view?.configured
  }

  /**
   * Re-read after the Host reported a change to a reference.
   * @param ref - the changed reference.
   */
  changed(ref: string): void {
    if (ref === this.asked) void this.refresh(true)
  }

  /**
   * Store the password under the current reference, then read whether the Host now holds one.
   * @param value - the staged password.
   * @returns whether the Host reports a stored value afterwards.
   */
  async write(value: string): Promise<boolean> {
    const ref = this.reference()
    if (ref === undefined) return false
    const response = await this.remote.set(ref, value)
    return response.ok && await this.refresh(true) === true
  }

  dispose(): void { this.disposed = true }
}

/** Stages the section's settings and the password until the reader saves them. */
export class LdapSettingsForm {
  private readonly form: SettingsFormModel<LdapSettings>
  private readonly password: BindPasswordCredential
  private readonly state: SnapshotStore<LdapFormState>
  private readonly unsubscribe: (() => void)[]

  /**
   * @param scope - Host-backed configuration form of the plugin row.
   * @param credentials - the credentials Remote that stores the service account's password.
   */
  constructor(scope: SettingsFormScope<LdapSettings>, credentials: LdapCredentialRemote) {
    // The password is written after the section, so a renamed reference is already the saved one.
    this.password = new BindPasswordCredential(credentials, () => scope.getSnapshot().value?.bindPasswordEnv)
    this.form = new SettingsFormModel(scope, [
      switchField('enabled'),
      patternField('url', /^ldaps?:\/\/[^\s/?#]+\/?$/u),
      switchField('startTls'),
      settingsTextField('bindDn'),
      patternField('bindPasswordEnv', /^[A-Za-z_][A-Za-z0-9_]*$/u),
      settingsTextField('baseDn'),
      patternField('userFilter', /^\(.*\{username\}.*\)$/u),
      allowedUsersField(),
      settingsNumberField('timeoutMs'),
    ], [{ field: 'bindPassword', write: value => this.password.write(value) }])
    const project = (): LdapFormState => ({
      ...this.form.shell(),
      ...Object.fromEntries(LDAP_INPUT_FIELDS.map(field => [field, this.form.field(field)])) as Record<LdapInputField, SettingsFieldState>,
      enabled: this.form.field('enabled'),
      startTls: this.form.field('startTls'),
      bindPassword: this.form.field('bindPassword'),
      missing: this.missing(),
      password: this.password.store.getSnapshot(),
    })
    this.state = this.form.bind(project)
    this.unsubscribe = [
      this.password.store.subscribe(() => { this.state.set(project()) }),
      scope.subscribe(() => { void this.password.refresh() }),
    ]
    void this.password.refresh()
  }

  /**
   * Build the registration face for the settings section.
   * @returns draft observable and shared edit and save actions; the save refuses while a required field is empty.
   */
  inject(): LdapSettingsInjected {
    const actions = this.form.actions()
    return {
      hooks: { ldapForm: this.state },
      ...actions,
      save: () => { if (this.missing().length === 0) actions.save() },
    }
  }

  /**
   * Re-read the stored password's state after the Host reported a change to a credential reference.
   * @param ref - the changed reference.
   */
  refreshCredential(ref: string): void { this.password.changed(ref) }

  /** Release the accepted-value and credential subscriptions. */
  dispose(): void {
    for (const off of this.unsubscribe) off()
    this.password.dispose()
    this.form.dispose()
  }

  private missing(): LdapRequiredField[] {
    if (this.form.field('enabled').text !== 'true') return []
    return LDAP_REQUIRED_FIELDS.filter(field => this.form.field(field).text.trim() === '')
  }
}
