/** The Skills page: every resolved skill, grouped into the skills this page writes and the read-only rest. */
import { useCallback, useEffect, useMemo, useState, type ChangeEvent, type ReactNode } from 'react'
import {
  Button, IconPlusOutlineRegular, IconSearchOutlineRegular, IconSkillOutlineRegular, Input, Modal, PathLabel, Tag,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace, PropsLocale, PropsRuntime, TranslateNS } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import { TextSearchIndex } from '@deepseek-ai/dsh-util-text-search'
import type { ManagedSkill, SkillSaveOutcome } from '../types.ts'
import type { NS, SkillManagerKey } from './locales.ts'
import { failureText, SkillForm, type SkillFormTarget } from './SkillForm.tsx'
import type { SkillFailure, SkillsFace } from './skills-store.ts'
import css from './SkillsPage.module.css'

/** The page's props: the `main` seat's runtime share, the controller's face, and the Skills page dictionary. */
export type SkillsPageProps = PropsRuntime<'main'> & InjectFace<SkillsFace> & PropsLocale<typeof NS>

type Translate = TranslateNS<typeof NS>

/** Labels of the sources the skill providers in this repository report; another source shows its own name. */
const SOURCE_LABELS = new Map<string, SkillManagerKey>([
  ['user-dsh', 'source.user-dsh'],
  ['user-agents', 'source.user-agents'],
  ['project-dsh', 'source.project-dsh'],
  ['project-agents', 'source.project-agents'],
  ['custom', 'source.custom'],
  ['bundled', 'source.bundled'],
  ['runtime', 'source.runtime'],
])

/**
 * The label of a skill's source.
 * @param source - the source the registry reports.
 * @param t - the Skills page dictionary.
 * @returns the localized label, or the source itself when this page has no label for it.
 */
export function sourceLabel(source: string, t: Translate): string {
  const key = SOURCE_LABELS.get(source)
  return key === undefined ? source : t(key)
}

/** The dialog key, which remounts the form for each target. */
function formKey(target: SkillFormTarget): string {
  return target.kind === 'new' ? '' : target.name
}

/** The folder a removal deletes: the editable skill's `SKILL.md` folder. */
function folderOf(skill: ManagedSkill, root: string): string {
  return skill.path === undefined ? root : skill.path.replace(/[\\/]SKILL\.md$/, '')
}

/**
 * Render the Skills page. It starts following the list on mount, filters it with the client search rule over the
 * names, source labels, descriptions, guidance, and paths, and opens the create, edit, and delete dialogs.
 * @param props - the list hook, the controller's actions, and the dictionary.
 * @returns the page.
 */
export function SkillsPage({ useSkills, ensure, retry, read, save, remove, t }: SkillsPageProps): ReactNode {
  const state = useSkills(snapshot => snapshot)
  const [query, setQuery] = useState('')
  const [form, setForm] = useState<SkillFormTarget | undefined>(undefined)
  const [deleting, setDeleting] = useState<ManagedSkill | undefined>(undefined)
  const [unlisted, setUnlisted] = useState<string | undefined>(undefined)
  useEffect(() => { ensure() }, [ensure])

  const list = state.list
  const skills = list?.skills
  const index = useMemo(() => new TextSearchIndex(skills ?? [], skill => ({
    fuzzy: [skill.name, sourceLabel(skill.source, t)],
    substring: [skill.description, skill.whenToUse, skill.path],
  })), [skills, t])
  const shown = index.search(query)
  const own = shown.filter(skill => skill.editable)
  const other = shown.filter(skill => !skill.editable)
  const searching = query.trim() !== ''

  const saved = useCallback((outcome: SkillSaveOutcome): void => {
    setForm(undefined)
    setUnlisted(outcome.kind === 'unlisted' ? outcome.path : undefined)
  }, [])
  const openNew = useCallback((): void => { setForm({ kind: 'new' }) }, [])
  const openEdit = useCallback((skill: ManagedSkill): void => { setForm({ kind: 'edit', name: skill.name }) }, [])
  const closeForm = useCallback((): void => { setForm(undefined) }, [])
  const closeDelete = useCallback((): void => { setDeleting(undefined) }, [])
  const dismissUnlisted = useCallback((): void => { setUnlisted(undefined) }, [])
  const changeQuery = useCallback((event: ChangeEvent<HTMLInputElement>): void => { setQuery(event.currentTarget.value) }, [])
  const taken = useCallback((name: string): boolean => (skills ?? []).some(skill => skill.name === name), [skills])

  let listBody: ReactNode = null
  if (list === undefined) {
    if (state.status !== 'error') listBody = <ListSkeleton label={t('loading')} />
  } else if (list.skills.length === 0) {
    listBody = <p className={css.empty}>{t('empty')}</p>
  } else if (shown.length === 0) {
    listBody = <p className={css.empty}>{t('noMatch', { query: query.trim() })}</p>
  } else {
    listBody = (
      <>
        {own.length > 0 || !searching
          ? (
            <SkillGroup title={t('group.own')} hint={t('group.ownHint', { root: list.root })}
              empty={t('group.ownEmpty')} skills={own} t={t}
              onEdit={openEdit} onDelete={setDeleting} />
          )
          : null}
        {other.length > 0
          ? <SkillGroup title={t('group.other')} hint={t('group.otherHint')} skills={other} t={t} />
          : null}
      </>
    )
  }

  return (
    <div className={css.page}>
      <div className={css.pageScroll}>
        <div className={css.pageContent}>
          <header className={css.pageHeading}>
            <h1>{t('title')}</h1>
            <Button variant="primary" className={css.headerAction} icon={<IconPlusOutlineRegular size={14} />}
              onClick={openNew}>
              {t('new')}
            </Button>
          </header>
          <p className={css.summary}>{t('summary')}</p>
          <div className={css.search}>
            <Input type="search" icon={<IconSearchOutlineRegular size={14} />} value={query} placeholder={t('search')}
              aria-label={t('search')} onChange={changeQuery} />
          </div>
          {unlisted === undefined
            ? null
            : (
              <div className={css.notice} role="status">
                <p>{t('unlisted', { path: unlisted })}</p>
                <Button variant="ghost" size="sm" onClick={dismissUnlisted}>{t('dismiss')}</Button>
              </div>
            )}
          {state.status === 'error'
            ? (
              <div className={css.notice} role="alert">
                <p>{t('error')}</p>
                <Button variant="ghost" size="sm" onClick={retry}>{t('retry')}</Button>
              </div>
            )
            : null}
          {list !== undefined && !list.complete ? <p className={css.notice} role="status">{t('incomplete')}</p> : null}
          {listBody}
        </div>
      </div>
      {form === undefined
        ? null
        : (
          <SkillForm key={formKey(form)} target={form} read={read} save={save} t={t}
            taken={taken} onClose={closeForm} onSaved={saved} />
        )}
      {deleting === undefined || list === undefined
        ? null
        : (
          <DeleteDialog key={deleting.name} skill={deleting} folder={folderOf(deleting, list.root)} remove={remove} t={t}
            onClose={closeDelete} />
        )}
    </div>
  )
}

/** One group of rows under its heading; editable rows get Edit and Delete. */
function SkillGroup({ title, hint, empty, skills, t, onEdit, onDelete }: {
  readonly title: string
  readonly hint: string
  readonly empty?: string
  readonly skills: readonly ManagedSkill[]
  readonly t: Translate
  readonly onEdit?: (skill: ManagedSkill) => void
  readonly onDelete?: (skill: ManagedSkill) => void
}): ReactNode {
  return (
    <section className={css.group} aria-label={title}>
      <div className={css.groupHead}>
        <h2 className={css.groupTitle}>{title}</h2>
        <p className={css.groupHint}>{hint}</p>
      </div>
      {skills.length === 0
        ? <p className={css.groupHint}>{empty}</p>
        : (
          <ul className={css.rows}>
            {skills.map(skill => (
              <li key={skill.name} className={css.row}>
                <IconSkillOutlineRegular size={16} className={css.rowIcon} />
                <div className={css.rowMain}>
                  <div className={css.titleRow}>
                    <span className={css.name}>{skill.name}</span>
                    <Tag tone="neutral">{sourceLabel(skill.source, t)}</Tag>
                    <Invocation skill={skill} t={t} />
                  </div>
                  <span className={css.description}>{skill.description}</span>
                  {skill.editable || skill.path === undefined
                    ? null
                    : <span className={css.origin}><PathLabel path={skill.path} /></span>}
                </div>
                {onEdit === undefined || onDelete === undefined
                  ? null
                  : (
                    <RowActions skill={skill} t={t} onEdit={onEdit} onDelete={onDelete} />
                  )}
              </li>
            ))}
          </ul>
        )}
    </section>
  )
}

/** Tags for who can invoke a skill: `/name` for people, Model for the model, or a warning when neither can. */
function Invocation({ skill, t }: { readonly skill: ManagedSkill; readonly t: Translate }): ReactNode {
  if (!skill.userInvocable && !skill.modelInvocable) return <Tag tone="warning">{t('invoke.none')}</Tag>
  return (
    <>
      {skill.userInvocable
        ? <span title={t('invoke.user', { name: skill.name })}><Tag tone="info">{`/${skill.name}`}</Tag></span>
        : null}
      {skill.modelInvocable
        ? <span title={t('invoke.modelHint')}><Tag tone="info">{t('invoke.model')}</Tag></span>
        : null}
    </>
  )
}

/** First-read placeholder rows on the rows' own text-line layout. */
function ListSkeleton({ label }: { readonly label: string }): ReactNode {
  return (
    <section className={css.group} role="status" aria-label={label}>
      <ul className={css.rows} aria-hidden="true">
        {[0, 1, 2].map(row => (
          <li key={row} className={css.row}>
            <div className={css.rowMain}>
              <span className={`${css.name} ${css.skeletonText} ${css.skeletonTitle}`}>
                <span className={`${css.skeletonFill} ${css.skeletonBar}`} />
              </span>
              <span className={`${css.description} ${css.skeletonText} ${css.skeletonDescription}`}>
                <span className={`${css.skeletonFill} ${css.skeletonBar}`} />
              </span>
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** The Edit and Delete buttons of one editable row. */
function RowActions({ skill, t, onEdit, onDelete }: {
  readonly skill: ManagedSkill
  readonly t: Translate
  readonly onEdit: (skill: ManagedSkill) => void
  readonly onDelete: (skill: ManagedSkill) => void
}): ReactNode {
  const edit = useCallback((): void => { onEdit(skill) }, [onEdit, skill])
  const remove = useCallback((): void => { onDelete(skill) }, [onDelete, skill])
  return (
    <div className={css.rowActions}>
      <Button variant="ghost" size="sm" aria-label={t('editLabel', { name: skill.name })} onClick={edit}>{t('edit')}</Button>
      <Button variant="ghost" size="sm" aria-label={t('deleteLabel', { name: skill.name })} onClick={remove}>{t('delete')}</Button>
    </div>
  )
}

/** The confirmation before a removal; a refused removal keeps the dialog open with its reason. */
function DeleteDialog({ skill, folder, remove, t, onClose }: {
  readonly skill: ManagedSkill
  readonly folder: string
  readonly remove: SkillsFace['remove']
  readonly t: Translate
  readonly onClose: () => void
}): ReactNode {
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<Exclude<SkillFailure, { kind: 'problems' }> | undefined>(undefined)
  const confirm = useCallback((): void => {
    setBusy(true)
    setFailure(undefined)
    void remove(skill.name).then((result) => {
      setBusy(false)
      if (result.kind === 'removed') onClose()
      else setFailure(result.failure.kind === 'problems' ? { kind: 'unknown' } : result.failure)
    })
  }, [onClose, remove, skill.name])
  return (
    <Modal open tone="warning" onClose={onClose} title={t('deleteTitle', { name: skill.name })} closeLabel={t('close')}
      description={t('deleteBody', { folder })}
      footer={(
        <div className={css.footer}>
          <Button variant="ghost" onClick={onClose}>{t('cancel')}</Button>
          <Button variant="primary" data-modal-autofocus disabled={busy} onClick={confirm}>{t('delete')}</Button>
        </div>
      )}>
      {failure === undefined ? undefined : <p className={css.failure} role="alert">{failureText(failure, t)}</p>}
    </Modal>
  )
}
