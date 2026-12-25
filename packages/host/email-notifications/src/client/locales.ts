/** The email-notifications browser dictionaries and the copy builders of the Settings section. */

import type { SettingsFieldProps, SettingsFormLabels } from '@deepseek-ai/dsh-client-ui-primitives/client'

/** Locale namespace owned by the email-notifications browser plugin. */
export const NS = 'email-notifications'

/** English email-notifications strings. */
export const en = {
  'menu.subscribe': 'Email me the result',
  'menu.recipients': 'Change email recipients',
  'menu.unsubscribe': 'Stop emailing results',
  'menu.subscribed': 'Harness will email the result of each turn in this conversation.',
  'menu.recipientsChanged': 'Harness will email this conversation\'s results to the new recipients.',
  'menu.unsubscribed': 'Harness stopped emailing results for this conversation.',
  'menu.failed': 'Could not change result emails for this conversation. Try again.',
  'dialog.title': 'Email me the result',
  'dialog.changeTitle': 'Change email recipients',
  'dialog.description': 'When a turn in this conversation ends, Harness emails its answer or error to these addresses, with the files it delivered.',
  'dialog.recipients': 'Recipients',
  'dialog.hint': 'Separate addresses with commas or new lines.',
  'dialog.empty': 'Enter at least one address.',
  'dialog.invalid': 'Not an email address: {entries}',
  'dialog.failed': 'The recipients were not saved. Try again.',
  'dialog.cancel': 'Cancel',
  'dialog.save': 'Save',
  'dialog.saving': 'Saving...',
  'dialog.close': 'Close',
  'settings.title': 'Email results',
  'settings.intro': 'When a turn ends, email its answer or error, with the files it delivered, for each conversation switched on with Email me the result in its menu.',
  'settings.enabled': 'Enable result emails',
  'settings.enabled.hint': 'Harness connects only to the SMTP server below. A turn you stop sends nothing.',
  'settings.host': 'SMTP server',
  'settings.host.hint': 'A host name or IP address, such as smtp.example.com or 127.0.0.1.',
  'settings.port': 'Port',
  'settings.port.hint': 'Usually 587 for STARTTLS, 465 for TLS, and 25 for a local relay.',
  'settings.security': 'Connection security',
  'settings.security.hint': 'None sends mail and any password unencrypted; use it only for a relay on this computer or a trusted network.',
  'settings.security.starttls': 'STARTTLS',
  'settings.security.tls': 'TLS',
  'settings.security.none': 'None',
  'settings.username': 'Username',
  'settings.username.hint': 'Leave empty when the server accepts mail without signing in.',
  'settings.password': 'Password',
  'settings.password.hint': 'Saved in the credential store under the name below. Leave empty to keep the saved password.',
  'settings.password.stored': 'Saved',
  'settings.password.missing': 'Not saved',
  'settings.passwordEnv': 'Password credential name',
  'settings.passwordEnv.hint': 'The name the password is saved and read under, such as SMTP_PASSWORD.',
  'settings.from': 'Sender address',
  'settings.from.hint': 'The address the emails come from, such as harness@example.com.',
  'settings.to': 'Default recipients',
  'settings.to.hint': 'The addresses a conversation\'s Email me the result dialog starts with, and the test email\'s recipients. Separate them with commas.',
  'settings.linkBaseUrl': 'Harness address',
  'settings.linkBaseUrl.hint': 'The address you open Harness at, such as http://harness.example.com:8080/. Emails link to it when it is set.',
  'settings.invalid': 'Enter a valid value.',
  'settings.required': 'Required to enable result emails.',
  'settings.overridden': 'Changed',
  'settings.reset': 'Reset',
  'settings.unavailable': 'Email settings are not available.',
  'settings.readOnly': 'These settings are read-only.',
  'settings.saveFailed': 'The settings were not saved.',
  'settings.save': 'Save',
  'settings.saving': 'Saving...',
  'test.send': 'Send test email',
  'test.sending': 'Sending...',
  'test.hint': 'Sends to the default recipients with the saved settings. Save your changes first.',
  'delivery.loading': 'Reading the latest delivery...',
  'delivery.unavailable': 'The latest delivery could not be read.',
  'delivery.none': 'No email has been sent since Harness started.',
  'delivery.sent.turn': 'The last result email was sent at {time}.',
  'delivery.sent.test': 'The test email was sent at {time}.',
  'delivery.failed.turn': 'The last result email failed at {time}.',
  'delivery.failed.test': 'The test email failed at {time}.',
  'failure.EMAIL_SETTINGS_INCOMPLETE': 'Enter and save the SMTP server and the sender first.',
  'failure.EMAIL_NO_RECIPIENTS': 'There was no recipient. Enter default recipients here, or recipients in the conversation\'s dialog.',
  'failure.EMAIL_PASSWORD_UNAVAILABLE': 'The password could not be read from the credential store.',
  'failure.EMAIL_SMTP_FAILED': 'The SMTP server refused the email or did not answer.',
} as const

/** Stable keys of the email-notifications dictionaries. */
export type EmailNotificationsKey = keyof typeof en

/** A translator bound to this namespace. */
type Translate = (key: EmailNotificationsKey, params?: Record<string, string>) => string

/** The copy one text field of the section renders. */
export type FieldCopy = Pick<SettingsFieldProps, 'label' | 'hint' | 'overriddenLabel' | 'resetLabel' | 'invalidLabel'>

/** The text fields of the section; `password` has its own control. */
type TextField = 'host' | 'port' | 'username' | 'passwordEnv' | 'from' | 'to' | 'linkBaseUrl'

/**
 * The copy of the settings form frame.
 * @param t - the namespace translator.
 * @returns the unavailable, read-only, failed-save, and save labels.
 */
export function formLabels(t: Translate): SettingsFormLabels {
  return {
    unavailable: t('settings.unavailable'), readOnly: t('settings.readOnly'), saveFailed: t('settings.saveFailed'),
    save: t('settings.save'), saving: t('settings.saving'),
  }
}

/**
 * The copy of one text field.
 * @param t - the namespace translator.
 * @param field - the field.
 * @param required - whether switching emails on requires the empty field, which replaces the invalid message.
 * @returns the label, the hint, and the badge, reset, and invalid labels.
 */
export function fieldLabels(t: Translate, field: TextField, required: boolean): FieldCopy {
  return {
    label: t(`settings.${field}`), hint: t(`settings.${field}.hint`), overriddenLabel: t('settings.overridden'),
    resetLabel: t('settings.reset'), invalidLabel: t(required ? 'settings.required' : 'settings.invalid'),
  }
}
