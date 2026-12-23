/** Root overlay showing one share link, or the list of every shared link. */
import { useCallback, type FocusEvent, type ReactNode } from 'react'
import type { ObservableSnapshot } from '@deepseek-ai/dsh-client-store'
import { Button, Input, Modal } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type { ShareTarget, ShareView } from '../types.ts'
import type { ShareDialogState } from './controller.ts'
import { NS } from './locales.ts'
import css from './ShareDialog.module.css'

/** Wider than the default modal, so link text and list paths stay readable. */
const DIALOG_CLASS = String(css.dialog)

/** Copy of each failure the dialog reports. */
const FAILURE_COPY = {
  copy: 'dialog.copyFailed',
  stop: 'dialog.stopFailed',
} as const satisfies Record<NonNullable<ShareDialogState['failure']>, string>

/** Copy stating who can read what a link to each target serves. */
const DESCRIPTION_COPY = {
  session: 'dialog.sessionDescription',
  file: 'dialog.fileDescription',
  folder: 'dialog.folderDescription',
} as const satisfies Record<ShareTarget, string>

/** Select the whole link when its field takes focus. */
function selectAll(event: FocusEvent<HTMLInputElement>): void {
  event.currentTarget.select()
}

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
    : <p className={css.error} role="alert">{t(FAILURE_COPY[state.failure])}</p>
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
                <CopyButton share={share} copied={state.copied === share.id} copy={copy} t={t} />
                <StopButton share={share} stop={stop} t={t} />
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
    description = t(DESCRIPTION_COPY[share.target])
    stopButton = <StopButton share={share} stop={stop} t={t} />
    body = (
      <>
        <p className={css.label}>{share.path ?? share.label}</p>
        <div className={css.linkRow}>
          <span className={css.linkInput}>
            <Input readOnly value={url} aria-label={t('dialog.linkLabel')} data-modal-autofocus onFocus={selectAll} />
          </span>
          <CopyButton share={share} copied={state.copied === share.id} copy={copy} t={t} />
          <OpenButton url={url} t={t} />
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

/** Localized copy reader of the dialog. */
type Translate = ShareDialogProps['t']

/**
 * Render the copy control of one link; it reads Copied while that link is the last one copied.
 * @param props - the link, whether it was the last one copied, the copy action, and localized copy.
 * @returns the button.
 */
function CopyButton({ share, copied, copy, t }: {
  readonly share: ShareView
  readonly copied: boolean
  readonly copy: ShareDialogInjected['copy']
  readonly t: Translate
}): ReactNode {
  const onClick = useCallback((): void => { copy(share) }, [copy, share])
  return <Button variant="outline" onClick={onClick}>{copied ? t('dialog.copied') : t('dialog.copy')}</Button>
}

/**
 * Render the stop-sharing control of one link.
 * @param props - the link, the stop action, and localized copy.
 * @returns the button.
 */
function StopButton({ share, stop, t }: {
  readonly share: ShareView
  readonly stop: ShareDialogInjected['stop']
  readonly t: Translate
}): ReactNode {
  const onClick = useCallback((): void => { stop(share) }, [stop, share])
  return <Button variant="ghost" onClick={onClick}>{t('dialog.stop')}</Button>
}

/**
 * Render the control that opens one link in a new tab.
 * @param props - the link's URL and localized copy.
 * @returns the button.
 */
function OpenButton({ url, t }: { readonly url: string; readonly t: Translate }): ReactNode {
  const onClick = useCallback((): void => { window.open(url, '_blank', 'noopener,noreferrer') }, [url])
  return <Button variant="ghost" onClick={onClick}>{t('dialog.open')}</Button>
}
