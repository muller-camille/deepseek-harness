/**
 * Staged result-email settings over the plugin row's configuration form, the account password stored through the
 * credentials Remote, and the latest delivery with the test email.
 */

import { createSnapshotStore, type SnapshotStore } from '@deepseek-ai/dsh-client-store'
import {
  SettingsCredentials, SettingsFormModel, settingsNumberField, settingsTextField,
  type SettingsCredentialRemote, type SettingsFieldSpec, type SettingsFieldState, type SettingsFormActions,
  type SettingsFormScope, type SettingsFormShell,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import {
  ADDRESS_PATTERN, CREDENTIAL_REF_PATTERN, HOST_PATTERN, LINK_BASE_URL_PATTERN, SMTP_SECURITY, type SmtpSecurity,
} from '../patterns.ts'
import type { EmailDelivery } from '../types.ts'
import type { EmailNotificationsApi } from './api.ts'
import { parseRecipients } from './recipients.ts'

/** The volatile fields of the plugin's Config. */
export interface EmailSettings {
  enabled: boolean
  host?: string
  port: number
  security: SmtpSecurity
  username?: string
  passwordEnv: string
  from?: string
  to: string[]
  linkBaseUrl?: string
}

/** Text input fields in the order the section shows them. */
export const EMAIL_INPUT_FIELDS = ['host', 'port', 'username', 'passwordEnv', 'from', 'to', 'linkBaseUrl'] as const

/** One text input field's name. */
export type EmailInputField = typeof EMAIL_INPUT_FIELDS[number]

/** The fields the Host requires before result emails can be switched on. */
export const EMAIL_REQUIRED_FIELDS = ['host', 'from'] as const

/** One field that switching result emails on requires. */
export type EmailRequiredField = typeof EMAIL_REQUIRED_FIELDS[number]

/** Current drafts, the shared form status, and the stored password's state. */
export interface EmailFormState extends SettingsFormShell,
  Record<EmailInputField | 'enabled' | 'security' | 'password', SettingsFieldState> {
  /** Required fields that are empty while the staged policy switches emails on; any blocks the save. */
  missing: readonly EmailRequiredField[]
  /** Whether a password is stored under the saved credential name, or undefined before the Host answered. */
  passwordStored: boolean | undefined
}

/** What the delivery panel shows. */
export type EmailDeliveryView =
  | { readonly status: 'loading' }
  /** The Host did not answer the last read or test request. */
  | { readonly status: 'unavailable' }
  /** The latest delivery attempt, or null before the first one since the plugin started. */
  | { readonly status: 'ready'; readonly latest: EmailDelivery | null }

/** The delivery panel and whether a test email is in flight. */
export interface EmailDeliveryState {
  readonly view: EmailDeliveryView
  readonly sending: boolean
}

/** Registration-side form observables and edit callbacks. */
export interface EmailSettingsInjected extends SettingsFormActions {
  hooks: { emailForm: SnapshotStore<EmailFormState>; emailDelivery: SnapshotStore<EmailDeliveryState> }
  /** Read the latest delivery again. */
  refreshDelivery: () => void
  /** Send a test email with the saved settings. */
  sendTest: () => void
}

/**
 * The default recipients field: a comma- or whitespace-separated list of addresses, read as the recipients dialog
 * reads it. An empty draft clears the field.
 * @returns the field's conversion spec.
 */
export function recipientsField(): SettingsFieldSpec {
  return {
    field: 'to',
    format: value => Array.isArray(value) ? value.filter(item => typeof item === 'string').join(', ') : '',
    parse: (text) => {
      const { addresses, invalid } = parseRecipients(text)
      if (invalid.length > 0) return undefined
      return addresses.length === 0 ? { kind: 'clear' } : { kind: 'set', value: addresses }
    },
  }
}

/**
 * The connection security field: one of the accepted modes.
 * @returns the field's conversion spec.
 */
export function securityField(): SettingsFieldSpec {
  return {
    field: 'security',
    format: value => typeof value === 'string' ? value : '',
    parse: text => (SMTP_SECURITY as readonly string[]).includes(text) ? { kind: 'set', value: text } : undefined,
  }
}

function switchField(field: 'enabled'): SettingsFieldSpec {
  return {
    field,
    format: value => value === true ? 'true' : 'false',
    parse: text => ({ kind: 'set', value: text === 'true' }),
  }
}

/** Stages the section's settings and the password until the reader saves them. */
export class EmailSettingsForm {
  private readonly form: SettingsFormModel<EmailSettings>
  private readonly credentials: SettingsCredentials
  private readonly state: SnapshotStore<EmailFormState>
  private readonly delivery: EmailDeliveryPanel
  private readonly unsubscribe: (() => void)[]

  /**
   * @param scope - Host-backed configuration form of the plugin row.
   * @param remote - the credentials Remote that stores the account password.
   * @param api - the plugin's Host routes, for the latest delivery and the test email.
   */
  constructor(private readonly scope: SettingsFormScope<EmailSettings>, remote: SettingsCredentialRemote, api: EmailNotificationsApi) {
    this.credentials = new SettingsCredentials(remote)
    this.delivery = new EmailDeliveryPanel(api)
    this.form = new SettingsFormModel(scope, [
      switchField('enabled'),
      settingsTextField('host', { pattern: HOST_PATTERN }),
      settingsNumberField('port', { min: 1, max: 65_535, integer: true }),
      securityField(),
      settingsTextField('username'),
      settingsTextField('passwordEnv', { pattern: CREDENTIAL_REF_PATTERN }),
      settingsTextField('from', { pattern: ADDRESS_PATTERN }),
      recipientsField(),
      settingsTextField('linkBaseUrl', { pattern: LINK_BASE_URL_PATTERN }),
    ], [{ field: 'password', write: value => this.writePassword(value) }])
    const project = (): EmailFormState => {
      const reference = this.reference()
      return {
        ...this.form.shell(),
        ...Object.fromEntries(EMAIL_INPUT_FIELDS.map(field => [field, this.form.field(field)])) as
          Record<EmailInputField, SettingsFieldState>,
        enabled: this.form.field('enabled'),
        security: this.form.field('security'),
        password: this.form.field('password'),
        missing: this.missing(),
        passwordStored: reference === undefined ? undefined : this.credentials.configured(reference),
      }
    }
    this.state = this.form.bind(project)
    const observe = (): void => {
      const reference = this.reference()
      if (reference !== undefined) this.credentials.observe([reference])
    }
    this.unsubscribe = [
      this.credentials.subscribe(() => { this.state.set(project()) }),
      scope.subscribe(observe),
    ]
    observe()
  }

  /**
   * Build the registration face for the settings section.
   * @returns draft observables and shared edit and save actions; the save refuses while a required field is empty.
   */
  inject(): EmailSettingsInjected {
    const actions = this.form.actions()
    return {
      hooks: { emailForm: this.state, emailDelivery: this.delivery.store },
      ...actions,
      save: () => { if (this.missing().length === 0) actions.save() },
      refreshDelivery: () => { void this.delivery.refresh() },
      sendTest: () => { void this.delivery.test() },
    }
  }

  /**
   * Re-read whether a password is stored after the Host reported a change to a credential reference.
   * @param ref - the changed reference.
   */
  refreshCredential(ref: string): void { this.credentials.refresh(ref) }

  /** Release the accepted-value and credential subscriptions and stop publishing delivery reads. */
  dispose(): void {
    for (const off of this.unsubscribe) off()
    this.credentials.dispose()
    this.delivery.dispose()
    this.form.dispose()
  }

  /** The credential name the saved section names; the password is written after the section, so a renamed one is current. */
  private reference(): string | undefined {
    return this.scope.getSnapshot().value?.passwordEnv
  }

  private writePassword(value: string): Promise<boolean> {
    const reference = this.reference()
    return reference === undefined ? Promise.resolve(false) : this.credentials.write(reference, value)
  }

  private missing(): EmailRequiredField[] {
    if (this.form.field('enabled').text !== 'true') return []
    return EMAIL_REQUIRED_FIELDS.filter(field => this.form.field(field).text.trim() === '')
  }
}

/** The latest delivery and the test email; a status read publishes only while no later request has answered. */
export class EmailDeliveryPanel {
  /** State source for the section. */
  readonly store: SnapshotStore<EmailDeliveryState> = createSnapshotStore<EmailDeliveryState>({ view: { status: 'loading' }, sending: false })
  private sequence = 0
  private disposed = false

  /** @param api - the plugin's Host routes. */
  constructor(private readonly api: EmailNotificationsApi) {}

  /**
   * Read the latest delivery.
   * @returns after the answer is published or dropped.
   */
  async refresh(): Promise<void> {
    const sequence = ++this.sequence
    let latest: EmailDelivery | null | undefined
    try {
      latest = (await this.api.status())?.latest
    } catch (error: unknown) {
      console.debug('email-notifications: the delivery status request failed', error)
    }
    if (!this.live() || sequence !== this.sequence) return
    this.patch({ view: latest === undefined ? { status: 'unavailable' } : { status: 'ready', latest } })
  }

  /**
   * Send a test email with the saved settings; a request already in flight makes this a no-op.
   * @returns after the outcome is published.
   */
  async test(): Promise<void> {
    if (this.store.getSnapshot().sending || !this.live()) return
    this.patch({ sending: true })
    let delivery: EmailDelivery | undefined
    try {
      delivery = (await this.api.test())?.delivery
    } catch (error: unknown) {
      console.debug('email-notifications: the test email request failed', error)
    }
    if (!this.live()) return
    // The test's outcome is the newest delivery, so a status read still in flight must not replace it.
    this.sequence += 1
    this.patch({ sending: false, view: delivery === undefined ? { status: 'unavailable' } : { status: 'ready', latest: delivery } })
  }

  /** Stop publishing; answers that arrive later are dropped. */
  dispose(): void { this.disposed = true }

  /** Whether answers still publish; read again after each await, since dispose can run meanwhile. */
  private live(): boolean { return !this.disposed }

  private patch(change: Partial<EmailDeliveryState>): void {
    this.store.set({ ...this.store.getSnapshot(), ...change })
  }
}
