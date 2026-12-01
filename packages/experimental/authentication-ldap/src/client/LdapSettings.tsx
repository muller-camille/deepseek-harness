/** The LDAP sign-in row's page on the Plugins page: directory settings and the allowed users. */
import { useId, type ReactNode } from 'react'
import { SettingsForm, SettingsValueField, Switch } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-plugin-manager/client'
import type { LdapKey, NS } from './locales.ts'
import { LDAP_INPUT_FIELDS, type LdapSettingsInjected, type LdapInputField } from './settings-form.ts'
import css from './LdapSettings.module.css'

/** Props of the row page. */
export type LdapSettingsProps = PropsRuntime<'plugins.row.config'> & PropsLocale<typeof NS> & InjectFace<LdapSettingsInjected>

const HINTS: Partial<Record<LdapInputField, LdapKey>> = {
  url: 'settings.url.hint',
  bindPasswordEnv: 'settings.bindPasswordEnv.hint',
  userFilter: 'settings.userFilter.hint',
  allowedUsers: 'settings.allowedUsers.hint',
}

/**
 * Render the row's settings, or the number of allowed users in the summary view.
 * @param props - the Plugins page view, the staged form, and its actions.
 * @returns the form or the summary line.
 */
export function LdapSettings(props: LdapSettingsProps): ReactNode {
  const { t } = props
  const id = useId()
  const state = props.useLdapForm(value => value)
  if (props.view === 'summary') {
    const count = state.allowedUsers.text.split(/[\s,]+/u).filter(user => user !== '').length
    return t('settings.summary', { count: String(count) })
  }
  const disabled = !state.writable || state.saving
  const labels = {
    unavailable: t('settings.unavailable'), readOnly: t('settings.readOnly'), saveFailed: t('settings.saveFailed'),
    save: t('settings.save'), saving: t('settings.saving'),
  }
  return (
    <SettingsForm labels={labels} state={state} onSave={props.save} onDiscard={props.discard}>
      {LDAP_INPUT_FIELDS.map((field) => {
        const hint = HINTS[field]
        return (
          <SettingsValueField
            key={field}
            id={`${id}-${field}`}
            label={t(`settings.${field}`)}
            {...hint === undefined ? {} : { hint: t(hint, { username: '{username}' }) }}
            {...field === 'timeoutMs' ? { numeric: true } : {}}
            text={state[field].text}
            overridden={state[field].overridden}
            invalid={state[field].invalid}
            overriddenLabel={t('settings.overridden')}
            resetLabel={t('settings.reset')}
            invalidLabel={t('settings.invalid')}
            disabled={disabled}
            onEdit={(text) => { props.edit(field, text) }}
            onReset={() => { props.resetField(field) }}
          />
        )
      })}
      <div className={css.switchRow}>
        <div className={css.switchText}>
          <span className={css.switchTitle}>{t('settings.startTls')}</span>
          <span className={css.switchHint}>{t('settings.startTls.hint')}</span>
        </div>
        <Switch checked={state.startTls.text === 'true'} disabled={disabled} label={t('settings.startTls')}
          onChange={(next) => { props.edit('startTls', next ? 'true' : 'false') }} />
      </div>
    </SettingsForm>
  )
}
