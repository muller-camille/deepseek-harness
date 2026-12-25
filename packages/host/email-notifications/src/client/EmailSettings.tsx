/**
 * The Email results section in Settings: the Enable switch, the SMTP server and account, the addresses, the link, and
 * the latest delivery with the Send test email button.
 */
import { useCallback, useEffect, useId, type ReactNode } from 'react'
import { Button, SettingsForm, SettingsSecretField, SettingsValueField, Switch } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import { SMTP_SECURITY } from '../patterns.ts'
import type { EmailDelivery } from '../types.ts'
import { fieldLabels, formLabels, type NS } from './locales.ts'
import type { EmailDeliveryState, EmailFormState, EmailInputField, EmailRequiredField, EmailSettingsInjected } from './settings-form.ts'
import css from './EmailSettings.module.css'

/** Props of the settings section. */
export type EmailSettingsProps = PropsRuntime<'settings.section'> & PropsLocale<typeof NS> & InjectFace<EmailSettingsInjected>


/** Shared props of the controls inside one rendering. */
interface ControlContext {
  readonly props: EmailSettingsProps
  readonly state: EmailFormState
  readonly id: string
  readonly disabled: boolean
}

function isRequired(field: EmailInputField, missing: readonly EmailRequiredField[]): boolean {
  return (missing as readonly string[]).includes(field)
}

/** One text field; an empty field that switching emails on requires reads as invalid with the requirement as its message. */
function ValueField({ field, context }: { field: EmailInputField; context: ControlContext }): ReactNode {
  const { props, state, id, disabled } = context
  const { edit, resetField } = props
  const onEdit = useCallback((text: string): void => { edit(field, text) }, [edit, field])
  const onReset = useCallback((): void => { resetField(field) }, [field, resetField])
  const required = isRequired(field, state.missing)
  const copy = fieldLabels(props.t, field, required)
  return (
    <SettingsValueField {...state[field]} {...copy} id={`${id}-${field}`} numeric={field === 'port'}
      invalid={state[field].invalid || required} disabled={disabled} onEdit={onEdit} onReset={onReset} />
  )
}

function EnableRow({ context }: { context: ControlContext }): ReactNode {
  const { props: { t, edit }, state, disabled } = context
  const onChange = useCallback((next: boolean): void => { edit('enabled', next ? 'true' : 'false') }, [edit])
  return (
    <div className={css.switchRow}>
      <div className={css.switchText}>
        <span className={css.switchTitle}>{t('settings.enabled')}</span>
        <span className={css.switchHint}>{t('settings.enabled.hint')}</span>
      </div>
      <Switch checked={state.enabled.text === 'true'} disabled={disabled} label={t('settings.enabled')} onChange={onChange} />
    </div>
  )
}

function SecurityField({ context }: { context: ControlContext }): ReactNode {
  const { props: { t, edit, resetField }, state, id, disabled } = context
  const control = `${id}-security`
  return (
    <div className={css.field}>
      <div className={css.head}>
        <label className={css.label} htmlFor={control}>{t('settings.security')}</label>
        {state.security.overridden
          ? <button type="button" className={css.reset} disabled={disabled} onClick={() => { resetField('security') }}>{t('settings.reset')}</button>
          : null}
      </div>
      <select id={control} className={css.select} value={state.security.text} disabled={disabled}
        aria-describedby={`${control}-hint`} onChange={(event) => { edit('security', event.target.value) }}>
        {SMTP_SECURITY.map(mode => <option key={mode} value={mode}>{t(`settings.security.${mode}`)}</option>)}
      </select>
      <p id={`${control}-hint`} className={css.hint}>{t('settings.security.hint')}</p>
    </div>
  )
}

/** The status line for one delivery attempt. */
function deliveryLine(t: EmailSettingsProps['t'], delivery: EmailDelivery): string {
  const time = new Date(delivery.at).toLocaleString()
  return delivery.outcome === 'sent'
    ? t(`delivery.sent.${delivery.kind}`, { time })
    : t(`delivery.failed.${delivery.kind}`, { time })
}

function DeliveryPanel({ props, form, delivery, id }: {
  props: EmailSettingsProps
  form: EmailFormState
  delivery: EmailDeliveryState
  id: string
}): ReactNode {
  const { t, sendTest } = props
  const { view } = delivery
  let status: ReactNode
  switch (view.status) {
    case 'loading': status = <p className={css.status} role="status">{t('delivery.loading')}</p>; break
    case 'unavailable': status = <p className={css.failed} role="status">{t('delivery.unavailable')}</p>; break
    case 'ready': {
      const latest = view.latest
      if (latest === null) {
        status = <p className={css.status} role="status">{t('delivery.none')}</p>
        break
      }
      status = latest.outcome === 'sent'
        ? <p className={css.status} role="status">{deliveryLine(t, latest)}</p>
        : (
          <div className={css.failure} role="status">
            <p className={css.failed}>{deliveryLine(t, latest)} {t(`failure.${latest.code}`)}</p>
            <p className={css.reason}>{latest.reason}</p>
          </div>
        )
      break
    }
  }
  return (
    <div className={css.delivery}>
      <div className={css.testRow}>
        <Button variant="outline" size="sm" disabled={delivery.sending || form.dirty || form.saving}
          aria-describedby={`${id}-test-hint`} onClick={sendTest}>
          {delivery.sending ? t('test.sending') : t('test.send')}
        </Button>
        <span id={`${id}-test-hint`} className={css.hint}>{t('test.hint')}</span>
      </div>
      {status}
    </div>
  )
}

/**
 * Render the section: the Enable switch first, then the server, the account, and the addresses, and below the form
 * the latest delivery and the test button. While the staged policy switches emails on, the empty fields the Host
 * requires are marked and the save stays blocked.
 * @param props - the staged form, the delivery state, their actions, and localized copy.
 * @returns the section.
 */
export function EmailSettings(props: EmailSettingsProps): ReactNode {
  const { t, edit, refreshDelivery } = props
  const id = useId()
  const editPassword = useCallback((text: string): void => { edit('password', text) }, [edit])
  const state = props.useEmailForm(value => value)
  const delivery = props.useEmailDelivery(value => value)
  // Each opening of the section shows the delivery current at that moment.
  useEffect(() => { refreshDelivery() }, [refreshDelivery])
  const context: ControlContext = { props, state, id, disabled: !state.writable || state.saving }
  // A missing required field blocks the save like an invalid one.
  const shell = { ...state, invalid: state.invalid || state.missing.length > 0 }
  let stored: string | undefined
  if (state.passwordStored !== undefined) stored = t(state.passwordStored ? 'settings.password.stored' : 'settings.password.missing')
  const titleId = `${id}-title`
  return (
    <section aria-labelledby={titleId} className={css.section}>
      <header className={css.header}>
        <h2 className={css.title} id={titleId}>{t('settings.title')}</h2>
        <p className={css.intro}>{t('settings.intro')}</p>
      </header>
      <SettingsForm state={shell} labels={formLabels(t)} onDiscard={props.discard} onSave={props.save}>
        <EnableRow context={context} />
        <ValueField field="host" context={context} />
        <ValueField field="port" context={context} />
        <SecurityField context={context} />
        <ValueField field="username" context={context} />
        <SettingsSecretField
          id={`${id}-password`}
          label={t('settings.password')}
          hint={t('settings.password.hint')}
          text={state.password.text}
          configured={state.passwordStored === true}
          stateLabel={stored}
          disabled={context.disabled}
          onEdit={editPassword}
        />
        <ValueField field="passwordEnv" context={context} />
        <ValueField field="from" context={context} />
        <ValueField field="to" context={context} />
        <ValueField field="linkBaseUrl" context={context} />
      </SettingsForm>
      {state.available ? <DeliveryPanel props={props} form={state} delivery={delivery} id={id} /> : null}
    </section>
  )
}
