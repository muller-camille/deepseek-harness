/** The LDAP sign-in section in Settings: the Enable switch, the directory settings, the password, and the allowed users. */
import { useCallback, useId, type ReactNode } from 'react'
import { SettingsForm, SettingsSecretField, SettingsValueField, Switch } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type { LdapKey, NS } from './locales.ts'
import type { LdapFormState, LdapInputField, LdapRequiredField, LdapSettingsInjected, LdapSwitchField } from './settings-form.ts'
import css from './LdapSettings.module.css'

/** Props of the settings section. */
export type LdapSettingsProps = PropsRuntime<'settings.section'> & PropsLocale<typeof NS> & InjectFace<LdapSettingsInjected>

const HINTS: Partial<Record<LdapInputField, LdapKey>> = {
  url: 'settings.url.hint',
  bindPasswordEnv: 'settings.bindPasswordEnv.hint',
  userFilter: 'settings.userFilter.hint',
  allowedUsers: 'settings.allowedUsers.hint',
}

/** Shared props of the controls inside one rendering. */
interface ControlContext {
  readonly props: LdapSettingsProps
  readonly state: LdapFormState
  readonly id: string
  readonly disabled: boolean
}

function isRequired(field: LdapInputField, missing: readonly LdapRequiredField[]): boolean {
  return (missing as readonly string[]).includes(field)
}

function ValueField({ field, context }: { field: LdapInputField; context: ControlContext }): ReactNode {
  const { props: { t, edit, resetField }, state, id, disabled } = context
  const onEdit = useCallback((text: string): void => { edit(field, text) }, [edit, field])
  const onReset = useCallback((): void => { resetField(field) }, [field, resetField])
  const hint = HINTS[field]
  const required = isRequired(field, state.missing)
  return (
    <SettingsValueField
      id={`${id}-${field}`}
      label={t(`settings.${field}`)}
      {...hint === undefined ? {} : { hint: t(hint, { username: '{username}' }) }}
      {...field === 'timeoutMs' ? { numeric: true } : {}}
      text={state[field].text}
      overridden={state[field].overridden}
      invalid={state[field].invalid || required}
      overriddenLabel={t('settings.overridden')}
      resetLabel={t('settings.reset')}
      invalidLabel={t(required ? 'settings.required' : 'settings.invalid')}
      disabled={disabled}
      onEdit={onEdit}
      onReset={onReset}
    />
  )
}

function SwitchRow({ field, context }: { field: LdapSwitchField; context: ControlContext }): ReactNode {
  const { props: { t, edit }, state, disabled } = context
  const onChange = useCallback((next: boolean): void => { edit(field, next ? 'true' : 'false') }, [edit, field])
  return (
    <div className={css.switchRow}>
      <div className={css.switchText}>
        <span className={css.switchTitle}>{t(`settings.${field}`)}</span>
        <span className={css.switchHint}>{t(`settings.${field}.hint`)}</span>
      </div>
      <Switch checked={state[field].text === 'true'} disabled={disabled} label={t(`settings.${field}`)}
        onChange={onChange} />
    </div>
  )
}

/**
 * Render the section: the Enable switch first, then the directory settings and the allowed users. While the staged
 * policy switches sign-in on, the empty fields the Host requires are marked and the save stays blocked.
 * @param props - the staged form, its actions, and localized copy.
 * @returns the section.
 */
export function LdapSettings(props: LdapSettingsProps): ReactNode {
  const { t, edit } = props
  const id = useId()
  const editPassword = useCallback((text: string): void => { edit('bindPassword', text) }, [edit])
  const state = props.useLdapForm(value => value)
  const context: ControlContext = { props, state, id, disabled: !state.writable || state.saving }
  const labels = {
    unavailable: t('settings.unavailable'), readOnly: t('settings.readOnly'), saveFailed: t('settings.saveFailed'),
    save: t('settings.save'), saving: t('settings.saving'),
  }
  return (
    <section className={css.section} aria-labelledby={`${id}-title`}>
      <header className={css.header}>
        <h2 id={`${id}-title`} className={css.title}>{t('settings.title')}</h2>
        <p className={css.intro}>{t('settings.intro')}</p>
      </header>
      <SettingsForm labels={labels} state={{ ...state, invalid: state.invalid || state.missing.length > 0 }}
        onSave={props.save} onDiscard={props.discard}>
        <SwitchRow field="enabled" context={context} />
        <ValueField field="url" context={context} />
        <SwitchRow field="startTls" context={context} />
        <ValueField field="bindDn" context={context} />
        <SettingsSecretField
          id={`${id}-bindPassword`}
          label={t('settings.bindPassword')}
          hint={t('settings.bindPassword.hint')}
          text={state.bindPassword.text}
          configured={state.password.configured}
          stateLabel={t(state.password.configured ? 'settings.bindPassword.stored' : 'settings.bindPassword.missing')}
          disabled={context.disabled || !state.password.writable}
          onEdit={editPassword}
        />
        <ValueField field="bindPasswordEnv" context={context} />
        <ValueField field="baseDn" context={context} />
        <ValueField field="userFilter" context={context} />
        <ValueField field="allowedUsers" context={context} />
        <ValueField field="timeoutMs" context={context} />
      </SettingsForm>
    </section>
  )
}
