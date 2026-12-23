/** The dialog that creates a skill or edits an editable one. */
import { useCallback, useEffect, useId, useState, type ChangeEvent, type ReactNode } from 'react'
import { Button, Input, Modal, Switch } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots/client'
import { assertNever } from '@deepseek-ai/dsh-util-values'
import { emptySkillDraft, normalizeSkillDraft, skillDraftProblems } from '../draft.ts'
import type { SkillDraft, SkillRevision, SkillSaveOutcome } from '../types.ts'
import type { NS } from './locales.ts'
import type { SkillFailure, SkillFormProblem, SkillsFace } from './skills-store.ts'
import css from './SkillsPage.module.css'

/** What the dialog edits: a new skill, or the editable skill of a name. */
export type SkillFormTarget = { readonly kind: 'new' } | { readonly kind: 'edit'; readonly name: string }

/** The dialog's inputs. */
export interface SkillFormProps {
  readonly target: SkillFormTarget
  /** Whether a listed skill already uses a name; a new skill's name must not. */
  readonly taken: (name: string) => boolean
  readonly read: SkillsFace['read']
  readonly save: SkillsFace['save']
  /** Close the dialog without saving. */
  readonly onClose: () => void
  /** Close the dialog after a save, with the Host's outcome. */
  readonly onSaved: (outcome: SkillSaveOutcome) => void
  readonly t: TranslateNS<typeof NS>
}

/** The skill the dialog edits: being read, read with the revision a save names, or not readable. */
type Loaded =
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly revision: SkillRevision | undefined }
  | { readonly status: 'failed'; readonly failure: SkillFailure }

const NAME_PROBLEMS: readonly SkillFormProblem[] = ['name-missing', 'name-invalid', 'name-taken']

/**
 * The sentence that reports a failure other than draft problems.
 * @param failure - the failure of a read or save.
 * @param t - the Skills page dictionary.
 * @returns the localized sentence.
 */
export function failureText(failure: Exclude<SkillFailure, { kind: 'problems' }>, t: TranslateNS<typeof NS>): string {
  switch (failure.kind) {
    case 'conflict': return t('failure.conflict')
    case 'not-editable': return t('failure.notEditable')
    case 'failed': return t('failure.failed', { message: failure.message })
    case 'unknown': return t('failure.unknown')
    /* v8 ignore next -- closed failure union; a new kind fails to compile here */
    default: return assertNever(failure)
  }
}

/**
 * Render the create or edit dialog. A new skill starts empty with both switches on; an edited skill is read first,
 * and its name stays fixed because it names the skill's folder. Problems show after the first save attempt and
 * update as the fields change; a refused save keeps every field.
 * @param props - the target, the list's name check, the Remote actions, and the close callbacks.
 * @returns the dialog.
 */
export function SkillForm({ target, taken, read, save, onClose, onSaved, t }: SkillFormProps): ReactNode {
  const id = useId()
  const [draft, setDraft] = useState<SkillDraft>(emptySkillDraft)
  const [loaded, setLoaded] = useState<Loaded>(target.kind === 'new' ? { status: 'ready', revision: undefined } : { status: 'loading' })
  const [reads, setReads] = useState(0)
  const [attempted, setAttempted] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<SkillFailure | undefined>(undefined)

  useEffect(() => {
    if (target.kind === 'new') return undefined
    let current = true
    void read(target.name).then((result) => {
      if (!current) return
      if (result.kind === 'read') {
        setDraft(result.document.draft)
        setLoaded({ status: 'ready', revision: result.document.revision })
      } else {
        setLoaded({ status: 'failed', failure: result.failure })
      }
    })
    return () => { current = false }
  }, [target, read, reads])

  const local: SkillFormProblem[] = skillDraftProblems(normalizeSkillDraft(draft))
  if (target.kind === 'new' && taken(draft.name.trim())) local.push('name-taken')
  const remote = failure?.kind === 'problems' ? failure.problems : []
  const problems = [...new Set([...attempted ? local : [], ...remote])]
  const nameProblems = problems.filter(problem => NAME_PROBLEMS.includes(problem))
  const descriptionProblems = problems.filter(problem => problem === 'description-missing')

  // An edit clears the problems the Host reported for the previous draft.
  const change = useCallback((patch: Partial<SkillDraft>): void => {
    setDraft(previous => ({ ...previous, ...patch }))
    setFailure(current => current?.kind === 'problems' ? undefined : current)
  }, [])
  const changeName = useCallback((event: ChangeEvent<HTMLInputElement>): void => { change({ name: event.currentTarget.value }) }, [change])
  const changeDescription = useCallback(
    (event: ChangeEvent<HTMLInputElement>): void => { change({ description: event.currentTarget.value }) },
    [change],
  )
  const changeWhenToUse = useCallback(
    (event: ChangeEvent<HTMLInputElement>): void => { change({ whenToUse: event.currentTarget.value }) },
    [change],
  )
  const changeUserInvocable = useCallback((next: boolean): void => { change({ userInvocable: next }) }, [change])
  const changeModelInvocable = useCallback((next: boolean): void => { change({ modelInvocable: next }) }, [change])

  const reload = useCallback((): void => {
    setFailure(undefined)
    setLoaded({ status: 'loading' })
    setReads(count => count + 1)
  }, [])

  const submit = async (): Promise<void> => {
    setAttempted(true)
    if (loaded.status !== 'ready' || local.length > 0 || busy) return
    setBusy(true)
    setFailure(undefined)
    const result = await save(draft, loaded.revision)
    setBusy(false)
    if (result.kind === 'saved') onSaved(result.outcome)
    else setFailure(result.failure)
  }

  const formId = `${id}-form`
  const editing = target.kind === 'edit'
  let content: ReactNode
  switch (loaded.status) {
    case 'loading':
      content = <p className={css.loading} role="status">{t('form.loading')}</p>
      break
    case 'failed':
      content = <p className={css.failure} role="alert">{readFailureText(loaded.failure, t)}</p>
      break
    case 'ready':
      content = (
        <form id={formId} className={css.form} noValidate onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}>
          <Field id={`${id}-name`} label={t('form.name')} hint={t(editing ? 'form.nameLocked' : 'form.nameHint')}
            problems={nameProblems} t={t}>
            <div className={css.input}>
              <Input id={`${id}-name`} value={draft.name} disabled={editing} autoComplete="off"
                spellCheck={false} aria-invalid={nameProblems.length > 0} aria-describedby={`${id}-name-note`}
                data-modal-autofocus={editing ? undefined : ''} onChange={changeName} />
            </div>
          </Field>
          <Field id={`${id}-description`} label={t('form.description')} hint={t('form.descriptionHint')}
            problems={descriptionProblems} t={t}>
            <div className={css.input}>
              <Input id={`${id}-description`} value={draft.description} autoComplete="off"
                aria-invalid={descriptionProblems.length > 0} aria-describedby={`${id}-description-note`}
                data-modal-autofocus={editing ? '' : undefined}
                onChange={changeDescription} />
            </div>
          </Field>
          <Field id={`${id}-when`} label={t('form.whenToUse')} hint={t('form.whenToUseHint')} problems={[]} t={t}>
            <div className={css.input}>
              <Input id={`${id}-when`} value={draft.whenToUse} autoComplete="off"
                aria-describedby={`${id}-when-note`} onChange={changeWhenToUse} />
            </div>
          </Field>
          <Field id={`${id}-body`} label={t('form.body')} hint={t('form.bodyHint')} problems={[]} t={t}>
            <textarea id={`${id}-body`} className={css.textarea} value={draft.body} rows={8} spellCheck={false}
              aria-describedby={`${id}-body-note`} onChange={(event) => { change({ body: event.currentTarget.value }) }} />
          </Field>
          <div className={css.switchRow}>
            <span aria-hidden="true">{t('form.userInvocable')}</span>
            <Switch checked={draft.userInvocable} label={t('form.userInvocable')}
              onChange={changeUserInvocable} />
          </div>
          <div className={css.switchRow}>
            <span aria-hidden="true">{t('form.modelInvocable')}</span>
            <Switch checked={draft.modelInvocable} label={t('form.modelInvocable')}
              onChange={changeModelInvocable} />
          </div>
          {failure === undefined || failure.kind === 'problems'
            ? null
            : <SaveFailure failure={failure} onReload={reload} t={t} />}
        </form>
      )
      break
    /* v8 ignore next -- closed load union; a new status fails to compile here */
    default: content = assertNever(loaded)
  }
  return (
    <Modal open onClose={onClose} title={t(editing ? 'form.editTitle' : 'form.newTitle')} closeLabel={t('close')}
      footer={(
        <div className={css.footer}>
          <Button variant="ghost" onClick={onClose}>{t('cancel')}</Button>
          <Button variant="primary" type="submit" form={formId} disabled={busy || loaded.status !== 'ready'}>
            {t(editing ? 'form.save' : 'form.create')}
          </Button>
        </div>
      )}>
      {content}
    </Modal>
  )
}

/** The failure of the last save other than draft problems; a conflict offers to read the skill again. */
function SaveFailure({ failure, onReload, t }: {
  readonly failure: Exclude<SkillFailure, { kind: 'problems' }>
  readonly onReload: () => void
  readonly t: TranslateNS<typeof NS>
}): ReactNode {
  return (
    <div className={css.failure} role="alert">
      <p>{failureText(failure, t)}</p>
      {failure.kind === 'conflict'
        ? <Button variant="outline" size="sm" onClick={onReload}>{t('failure.reload')}</Button>
        : null}
    </div>
  )
}

/** The sentence that reports a failed read; a read refuses only as `not-editable` or `failed`, or gets no answer. */
function readFailureText(failure: SkillFailure, t: TranslateNS<typeof NS>): string {
  if (failure.kind === 'failed') return t('failure.readFailed', { message: failure.message })
  return failureText(failure.kind === 'problems' ? { kind: 'unknown' } : failure, t)
}

/** One labeled field with its hint, or its problems once there are any. */
function Field({ id, label, hint, problems, t, children }: {
  readonly id: string
  readonly label: string
  readonly hint: string
  readonly problems: readonly SkillFormProblem[]
  readonly t: TranslateNS<typeof NS>
  readonly children: ReactNode
}): ReactNode {
  return (
    <div className={css.field}>
      <label className={css.label} htmlFor={id}>{label}</label>
      {children}
      {problems.length > 0
        ? <p id={`${id}-note`} className={css.problem} role="alert">{problems.map(problem => t(`problem.${problem}`)).join(' ')}</p>
        : <p id={`${id}-note`} className={css.hint}>{hint}</p>}
    </div>
  )
}
