/** Root overlay showing one share link, or the list of every shared link. */
import type { ReactNode } from 'react'
import type { ObservableSnapshot } from '@deepseek-ai/dsh-client-store'
import { Button, Input, Modal } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type { ShareView } from '../types.ts'
import type { ShareDialogState } from './controller.ts'
import { NS } from './locales.ts'
import css from './ShareDialog.module.css'

/** Wider than the default modal, so link text and list paths stay readable. */
const DIALOG_CLASS = String(css.dialog)

/** Dialog state and actions bound into the root overlay entry. */
export interface ShareDialogInjected {
  hooks: { shareDialog: ObservableSnapshot<ShareDialogState> }
  close: () => void
  copy: (share: ShareView) => void
  stop: (share: ShareView) => void
  showList: () => void
  linkOf: (share: ShareView) => string
}

/** Root runtime, localized copy, and the injected dialog state and actions. */
export type ShareDialogProps = PropsRuntime<'shell.overlay'> & PropsLocale<typeof NS> & InjectFace<ShareDialogInjected>

/**
 * Show the share dialog while it is open.
 * @param props - root runtime, bound controller state and actions, and localized copy.
 * @returns the modal, or null while the dialog is closed.
 */
export function ShareDialog({ useShareDialog, close, copy, stop, showList, linkOf, t }: ShareDialogProps): ReactNode {
  const state = useShareDialog(value => value)
  const { view } = state
  if (view === null) return null
  const failure = state.failure === null
    ? null
    : <p className={css.error} role="alert">{t(state.failure === 'copy' ? 'dialog.copyFailed' : 'dialog.stopFailed')}</p>
  const done = <Button variant="primary" onClick={close}>{t('dialog.done')}</Button>

  if (view.kind === 'list') {
    const { list } = view
    let body: ReactNode
    if (list.status === 'loading') body = <p className={css.notice}>{t('dialog.loading')}</p>
    else if (list.status === 'failed') body = <p className={css.error}>{t('dialog.listFailed')}</p>
    else if (list.shares.length === 0) body = <p className={css.notice}>{t('dialog.empty')}</p>
    else {
      body = (
        <ul className={css.list}>
          {list.shares.map(share => (
            <li key={share.id} className={css.row}>
              <span className={css.rowText}>
                <span className={css.rowLabel} title={share.label}>{share.label}</span>
                <span className={css.rowDetail} title={share.path ?? linkOf(share)}>
                  {`${t(`kind.${share.target}`)} · ${share.path ?? linkOf(share)}`}
                </span>
              </span>
              <span className={css.actions}>
                <Button variant="outline" onClick={() => { copy(share) }}>
                  {state.copied === share.id ? t('dialog.copied') : t('dialog.copy')}
                </Button>
                <Button variant="ghost" onClick={() => { stop(share) }}>{t('dialog.stop')}</Button>
              </span>
            </li>
          ))}
        </ul>
      )
    }
    return (
      <Modal open className={DIALOG_CLASS} onClose={close} title={t('dialog.listTitle')} closeLabel={t('dialog.close')} footer={done}>
        <div className={css.body}>{body}{failure}</div>
      </Modal>
    )
  }

  const { link } = view
  let body: ReactNode
  let description: string | undefined
  let stopButton: ReactNode = null
  if (link.status === 'creating') body = <p className={css.notice}>{t('dialog.creating')}</p>
  else if (link.status === 'failed') body = <p className={css.error}>{t('dialog.createFailed')}</p>
  else if (link.status === 'revoked') body = <p className={css.notice}>{t('dialog.revoked')}</p>
  else {
    const { share } = link
    const url = linkOf(share)
    description = t(share.target === 'session' ? 'dialog.sessionDescription' : share.target === 'file' ? 'dialog.fileDescription' : 'dialog.folderDescription')
    stopButton = <Button variant="ghost" onClick={() => { stop(share) }}>{t('dialog.stop')}</Button>
    body = (
      <>
        <p className={css.label}>{share.path ?? share.label}</p>
        <div className={css.linkRow}>
          <span className={css.linkInput}>
            <Input readOnly value={url} aria-label={t('dialog.linkLabel')} data-modal-autofocus onFocus={(event) => { event.currentTarget.select() }} />
          </span>
          <Button variant="outline" onClick={() => { copy(share) }}>
            {state.copied === share.id ? t('dialog.copied') : t('dialog.copy')}
          </Button>
          <Button variant="ghost" onClick={() => { window.open(url, '_blank', 'noopener,noreferrer') }}>{t('dialog.open')}</Button>
        </div>
      </>
    )
  }
  return (
    <Modal
      open
      className={DIALOG_CLASS}
      onClose={close}
      title={t('dialog.title')}
      {...description === undefined ? {} : { description }}
      closeLabel={t('dialog.close')}
      footer={<>{stopButton}<Button variant="ghost" onClick={showList}>{t('dialog.all')}</Button>{done}</>}
    >
      <div className={css.body}>{body}{failure}</div>
    </Modal>
  )
}
