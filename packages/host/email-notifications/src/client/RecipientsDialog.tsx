/**
 * The `shell.overlay` dialog in which the owner types the addresses one conversation's result emails go to. Save
 * switches the conversation on with that list, or replaces its list; Cancel changes nothing.
 */
import { useCallback, useId, useState, type ReactNode } from 'react'
import { Button, Modal } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { SnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { NS } from './locales.ts'
import { parseRecipients, type RecipientsRequest } from './recipients.ts'
import css from './RecipientsDialog.module.css'

/** Dialog state and actions bound into the root overlay entry. */
export interface RecipientsDialogInjected {
  hooks: { emailRecipients: SnapshotStore<RecipientsRequest | null> }
  /** Close the dialog without changing anything. */
  close: () => void
  /**
   * Save one conversation's recipients, switching it on when it is off; the dialog closes once the Host accepts them.
   * @param sessionId - the conversation.
   * @param recipients - its valid, non-empty address list.
   * @returns whether the Host accepted the list.
   */
  save: (sessionId: SessionId, recipients: readonly string[]) => Promise<boolean>
}

/** Root runtime, localized copy, and the injected dialog state and actions. */
export type RecipientsDialogProps = PropsRuntime<'shell.overlay'> & PropsLocale<typeof NS> & InjectFace<RecipientsDialogInjected>

/**
 * Show the recipients dialog while one is requested; each request starts a fresh draft.
 * @param props - the request hook, the close and save actions, and localized copy.
 * @returns the dialog, or null while none is requested.
 */
export function RecipientsDialogView({ useEmailRecipients, close, save, t }: RecipientsDialogProps): ReactNode {
  const request = useEmailRecipients(value => value)
  if (request === null) return null
  return <RecipientsForm key={`${request.sessionId}:${String(request.subscribed)}`} request={request} close={close} save={save} t={t} />
}

/** One request's dialog: the draft starts from the request's addresses, one per line. */
function RecipientsForm({ request, close, save, t }: {
  request: RecipientsRequest
  close: () => void
  save: RecipientsDialogInjected['save']
  t: RecipientsDialogProps['t']
}): ReactNode {
  const id = useId()
  const [draft, setDraft] = useState(request.recipients.join('\n'))
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  const { addresses, invalid } = parseRecipients(draft)
  const blocked = saving || addresses.length === 0 || invalid.length > 0
  const cancel = useCallback((): void => { if (!saving) close() }, [close, saving])
  // Save is disabled while the draft is blocked, so a confirm always has a valid list.
  const confirm = useCallback((): void => {
    setSaving(true)
    setFailed(false)
    void save(request.sessionId, addresses).then((saved) => {
      // A saved list closes the dialog, which unmounts this form.
      if (saved) return
      setSaving(false)
      setFailed(true)
    })
  }, [addresses, request.sessionId, save])
  let message: string
  if (invalid.length > 0) message = t('dialog.invalid', { entries: invalid.join(', ') })
  else if (addresses.length === 0) message = t('dialog.empty')
  else message = t('dialog.hint')
  return (
    <Modal
      open
      onClose={cancel}
      closeLabel={t('dialog.close')}
      title={t(request.subscribed ? 'dialog.changeTitle' : 'dialog.title')}
      description={t('dialog.description')}
      className={String(css.dialog)}
      footer={(
        <>
          <Button variant="outline" disabled={saving} onClick={cancel}>{t('dialog.cancel')}</Button>
          <Button variant="primary" disabled={blocked} onClick={confirm}>{t(saving ? 'dialog.saving' : 'dialog.save')}</Button>
        </>
      )}
    >
      <div className={css.body}>
        <label className={css.label} htmlFor={`${id}-recipients`}>{t('dialog.recipients')}</label>
        <textarea
          id={`${id}-recipients`}
          className={css.recipients}
          value={draft}
          rows={4}
          spellCheck={false}
          autoComplete="off"
          data-modal-autofocus
          disabled={saving}
          {...invalid.length > 0 ? { 'aria-invalid': true } : {}}
          aria-describedby={`${id}-message`}
          onChange={(event) => { setDraft(event.target.value); setFailed(false) }}
        />
        <p id={`${id}-message`} className={invalid.length > 0 ? css.invalid : css.hint}>{message}</p>
        {failed ? <p className={css.invalid} role="alert">{t('dialog.failed')}</p> : null}
      </div>
    </Modal>
  )
}
