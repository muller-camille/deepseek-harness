// @vitest-environment jsdom
/**
 * The Skills page lists the skills in their groups with a search, creates and edits a skill in its dialog, and
 * deletes one after a confirmation.
 */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { bindSnapshotSelector, makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import { en } from '../src/client/locales.ts'
import type { SkillReadResult, SkillRemoveResult, SkillSaveResult, SkillsState } from '../src/client/skills-store.ts'
import { SkillsPage, sourceLabel, type SkillsPageProps } from '../src/client/SkillsPage.tsx'
import { SkillsPanelIcon } from '../src/client/SkillsPanelIcon.tsx'
import type { ManagedSkill, ManagedSkillList, SkillDocument, SkillDraft, SkillRevision } from '../src/types.ts'

afterEach(cleanup)

const t = makeTranslate(en) as SkillsPageProps['t']
const ROOT = '/home/me/.dsh/skills'
const REVISION = 'r1' as SkillRevision

const OWN: ManagedSkill = {
  name: 'release-notes', description: 'Write release notes', whenToUse: 'When a release is cut', source: 'user-dsh',
  path: `${ROOT}/release-notes/SKILL.md`, userInvocable: true, modelInvocable: true, editable: true,
}
const QUIET: ManagedSkill = {
  name: 'quiet', description: 'Only the model loads it', source: 'user-dsh', path: `${ROOT}/quiet/SKILL.md`,
  userInvocable: false, modelInvocable: true, editable: true,
}
const BUNDLED: ManagedSkill = {
  name: 'guide', description: 'Shipped guidance', source: 'bundled', path: '/opt/dsh/skills/guide/SKILL.md',
  userInvocable: true, modelInvocable: false, editable: false,
}
const PLUGIN: ManagedSkill = {
  name: 'hidden', description: 'Contributed by a plugin', source: 'mystery', userInvocable: false, modelInvocable: false, editable: false,
}
const LIST: ManagedSkillList = { root: ROOT, complete: true, skills: [BUNDLED, PLUGIN, QUIET, OWN] }
const DOCUMENT: SkillDocument = {
  draft: {
    name: 'release-notes', description: 'Write release notes', whenToUse: 'When a release is cut', body: 'Group the changes.',
    userInvocable: true, modelInvocable: true,
  },
  revision: REVISION,
  path: `${ROOT}/release-notes/SKILL.md`,
}

/** Render the page over a list state and scripted actions. */
function renderPage(state: SkillsState, actions: Partial<Pick<SkillsPageProps, 'read' | 'save' | 'remove'>> = {}) {
  const store = createSnapshotStore<SkillsState>(state)
  const props = {
    t,
    useSkills: bindSnapshotSelector(store),
    ensure: vi.fn(),
    retry: vi.fn(),
    read: actions.read ?? vi.fn(async (): Promise<SkillReadResult> => ({ kind: 'read', document: DOCUMENT })),
    save: actions.save ?? vi.fn(async (): Promise<SkillSaveResult> => ({ kind: 'saved', outcome: { kind: 'listed', skill: OWN } })),
    remove: actions.remove ?? vi.fn(async (): Promise<SkillRemoveResult> => ({ kind: 'removed' })),
  } as SkillsPageProps
  const view = render(<SkillsPage {...props} />)
  const set = (next: SkillsState): void => { act(() => { store.set(next) }) }
  return { props, view, set }
}

const ready = (list: ManagedSkillList = LIST): SkillsState => ({ status: 'ready', list })

/** The dialog the page opened. */
function dialog(): HTMLElement {
  return screen.getByRole('dialog')
}

function fill(label: string, value: string): void {
  fireEvent.change(within(dialog()).getByLabelText(label), { target: { value } })
}

async function submit(name: 'Create' | 'Save'): Promise<void> {
  await act(async () => { fireEvent.click(within(dialog()).getByRole('button', { name })) })
}

describe('the list', () => {
  it('starts following the list and shows skeleton rows until the first list', () => {
    const { props } = renderPage({ status: 'loading', list: undefined })
    expect(props.ensure).toHaveBeenCalledOnce()
    expect(screen.getByRole('status', { name: 'Loading skills' })).toBeTruthy()
    expect(screen.getByRole('heading', { level: 1, name: 'Skills' })).toBeTruthy()
  })

  it('offers a retry when the first list failed, and keeps a listed page beside the failure', () => {
    const { props, set } = renderPage({ status: 'error', list: undefined })
    expect(screen.queryByRole('status', { name: 'Loading skills' })).toBeNull()
    const alert = screen.getByRole('alert')
    expect(alert.textContent).toContain('The skills could not be loaded.')
    fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }))
    expect(props.retry).toHaveBeenCalledOnce()
    set({ status: 'error', list: LIST })
    expect(screen.getByRole('alert')).toBeTruthy()
    expect(screen.getByText('release-notes')).toBeTruthy()
  })

  it('groups the editable skills apart from the rest and says where each comes from and who can invoke it', () => {
    renderPage(ready({ ...LIST, complete: false }))
    expect(screen.getByRole('status').textContent).toBe(en.incomplete)
    const own = screen.getByRole('region', { name: 'Your skills' })
    expect(within(own).getByText(`Saved in ${ROOT}`)).toBeTruthy()
    expect(within(own).getAllByRole('listitem').map(row => row.textContent)).toEqual([
      'quietUser folderModelOnly the model loads itEditDelete',
      'release-notesUser folder/release-notesModelWrite release notesEditDelete',
    ])
    expect(within(own).getByText('/release-notes').closest('[title]')?.getAttribute('title'))
      .toBe('People can invoke it with /release-notes')
    expect(within(own).getAllByText('Model')[0]?.closest('[title]')?.getAttribute('title')).toBe(en['invoke.modelHint'])
    const other = screen.getByRole('region', { name: 'Other skills' })
    expect(within(other).getByText(en['group.otherHint'])).toBeTruthy()
    const [guide, hidden] = within(other).getAllByRole('listitem')
    expect(guide?.textContent).toContain('Built-in')
    expect(guide?.querySelector('[data-path-label]')?.getAttribute('title')).toBe(BUNDLED.path)
    expect(within(guide!).queryByRole('button')).toBeNull()
    expect(hidden?.textContent).toBe('hiddenmysteryNobody can invoke itContributed by a plugin')
  })

  it('says when there is no skill, and when the user has none of their own', () => {
    const { set } = renderPage(ready({ root: ROOT, complete: true, skills: [] }))
    expect(screen.getByText(en.empty)).toBeTruthy()
    set(ready({ root: ROOT, complete: true, skills: [BUNDLED] }))
    expect(within(screen.getByRole('region', { name: 'Your skills' })).getByText(en['group.ownEmpty'])).toBeTruthy()
  })

  it('filters by name, source, description, and path, and hides a group without matches', () => {
    renderPage(ready())
    const search = screen.getByRole('searchbox', { name: 'Search skills' })
    fireEvent.change(search, { target: { value: 'built' } })
    expect(screen.queryByRole('region', { name: 'Your skills' })).toBeNull()
    expect(within(screen.getByRole('region', { name: 'Other skills' })).getAllByRole('listitem')).toHaveLength(1)
    fireEvent.change(search, { target: { value: 'release cut' } })
    expect(screen.queryByRole('region', { name: 'Other skills' })).toBeNull()
    expect(within(screen.getByRole('region', { name: 'Your skills' })).getAllByRole('listitem')).toHaveLength(1)
    fireEvent.change(search, { target: { value: '/opt/dsh' } })
    expect(screen.getByText('guide')).toBeTruthy()
    fireEvent.change(search, { target: { value: '  zzz  ' } })
    expect(screen.getByText('No skills match “zzz”.')).toBeTruthy()
  })

  it('draws the sidebar entry\'s glyph at the size the sidebar asks for', () => {
    // The icon reads only the edge; the sidebar's other runtime props stay out of the render.
    const props = { size: 20 } as Parameters<typeof SkillsPanelIcon>[0]
    const { container } = render(<SkillsPanelIcon {...props} />)
    const glyph = container.querySelector('svg')
    expect(glyph?.getAttribute('width')).toBe('20')
    expect(glyph?.getAttribute('aria-hidden')).toBe('true')
  })

  it('labels the sources the providers report and shows another source as named', () => {
    expect(sourceLabel('project-agents', t)).toBe('Project')
    expect(sourceLabel('user-agents', t)).toBe('Shared agents folder')
    expect(sourceLabel('elsewhere', t)).toBe('elsewhere')
  })
})

describe('the skill dialog', () => {
  it('validates a new skill in the browser before it saves, then closes', async () => {
    const save = vi.fn(async (): Promise<SkillSaveResult> => ({ kind: 'saved', outcome: { kind: 'listed', skill: OWN } }))
    renderPage(ready(), { save })
    fireEvent.click(screen.getByRole('button', { name: 'New skill' }))
    expect(within(dialog()).getByText(en['form.nameHint'])).toBeTruthy()
    await submit('Create')
    expect(save).not.toHaveBeenCalled()
    expect(within(dialog()).getAllByRole('alert').map(alert => alert.textContent)).toEqual([en['problem.name-missing'], en['problem.description-missing']])
    fill('Name', 'Release Notes')
    expect(within(dialog()).getByLabelText('Name').getAttribute('aria-invalid')).toBe('true')
    expect(within(dialog()).getAllByRole('alert')[0]?.textContent).toBe(en['problem.name-invalid'])
    fill('Name', 'quiet')
    expect(within(dialog()).getAllByRole('alert')[0]?.textContent).toBe(en['problem.name-taken'])
    fill('Name', ' meeting-notes ')
    fill('Description', 'Summarize a meeting')
    fill('When to use', 'After a call')
    fill('Instructions', 'List the decisions.')
    fireEvent.click(within(dialog()).getByRole('switch', { name: en['form.userInvocable'] }))
    fireEvent.click(within(dialog()).getByRole('switch', { name: en['form.modelInvocable'] }))
    await submit('Create')
    expect(save).toHaveBeenCalledWith({
      name: ' meeting-notes ', description: 'Summarize a meeting', whenToUse: 'After a call', body: 'List the decisions.',
      userInvocable: false, modelInvocable: false,
    }, undefined)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('shows the problems the Host found until a field changes, and reports a failed save', async () => {
    const save = vi.fn<() => Promise<SkillSaveResult>>()
      .mockResolvedValueOnce({ kind: 'failed', failure: { kind: 'problems', problems: ['name-taken'] } })
      .mockResolvedValueOnce({ kind: 'failed', failure: { kind: 'failed', message: 'disk full' } })
      .mockResolvedValueOnce({ kind: 'failed', failure: { kind: 'unknown' } })
      .mockResolvedValueOnce({ kind: 'failed', failure: { kind: 'not-editable' } })
    renderPage({ status: 'loading', list: undefined }, { save })
    fireEvent.click(screen.getByRole('button', { name: 'New skill' }))
    fill('Name', 'notes')
    fill('Description', 'Summarize')
    await submit('Create')
    expect(within(dialog()).getByRole('alert').textContent).toBe(en['problem.name-taken'])
    fill('Description', 'Summarize briefly')
    expect(within(dialog()).queryByRole('alert')).toBeNull()
    await submit('Create')
    expect(within(dialog()).getByRole('alert').textContent).toBe('The change failed: disk full')
    await submit('Create')
    expect(within(dialog()).getByRole('alert').textContent).toBe(en['failure.unknown'])
    await submit('Create')
    expect(within(dialog()).getByRole('alert').textContent).toBe(en['failure.notEditable'])
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('submits once while a save is running', async () => {
    let finish: (result: SkillSaveResult) => void = () => {}
    const save = vi.fn(() => new Promise<SkillSaveResult>((resolve) => { finish = resolve }))
    renderPage(ready(), { save })
    fireEvent.click(screen.getByRole('button', { name: 'New skill' }))
    fill('Name', 'notes')
    fill('Description', 'Summarize')
    const form = dialog().querySelector('form')!
    fireEvent.submit(form)
    fireEvent.submit(form)
    expect(save).toHaveBeenCalledOnce()
    expect(within(dialog()).getByRole('button', { name: 'Create' }).hasAttribute('disabled')).toBe(true)
    await act(async () => { finish({ kind: 'saved', outcome: { kind: 'unlisted', path: `${ROOT}/notes/SKILL.md` } }) })
    expect(screen.queryByRole('dialog')).toBeNull()
    const notice = screen.getByText(/does not show it/).closest('[role="status"]') as HTMLElement
    expect(notice.textContent).toContain(`Saved to ${ROOT}/notes/SKILL.md`)
    fireEvent.click(within(notice).getByRole('button', { name: 'Dismiss' }))
    expect(screen.queryByText(/does not show it/)).toBeNull()
  })

  it('edits a skill read from the Host with its name fixed, and saves with the revision it read', async () => {
    const save = vi.fn(async (_draft: SkillDraft, _revision?: SkillRevision): Promise<SkillSaveResult> =>
      ({ kind: 'saved', outcome: { kind: 'listed', skill: OWN } }))
    const read = vi.fn(async (): Promise<SkillReadResult> => ({ kind: 'read', document: DOCUMENT }))
    renderPage(ready(), { read, save })
    fireEvent.click(screen.getByRole('button', { name: 'Edit release-notes' }))
    expect(within(dialog()).getByRole('status').textContent).toBe(en['form.loading'])
    await act(async () => {})
    expect(read).toHaveBeenCalledWith('release-notes')
    expect(within(dialog()).getByRole('heading', { name: 'Edit skill' })).toBeTruthy()
    const name = within(dialog()).getByLabelText('Name')
    expect(name.hasAttribute('disabled')).toBe(true)
    expect(within(dialog()).getByText(en['form.nameLocked'])).toBeTruthy()
    expect(within(dialog()).getByLabelText<HTMLTextAreaElement>('Instructions').value).toBe('Group the changes.')
    fill('Description', 'Write short release notes')
    await submit('Save')
    expect(save).toHaveBeenCalledWith({ ...DOCUMENT.draft, description: 'Write short release notes' }, REVISION)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('reloads a skill that changed on disk after a conflict', async () => {
    const read = vi.fn(async (): Promise<SkillReadResult> => ({ kind: 'read', document: DOCUMENT }))
    const save = vi.fn(async (): Promise<SkillSaveResult> => ({ kind: 'failed', failure: { kind: 'conflict' } }))
    renderPage(ready(), { read, save })
    fireEvent.click(screen.getByRole('button', { name: 'Edit release-notes' }))
    await act(async () => {})
    fill('Description', 'Mine')
    await submit('Save')
    expect(within(dialog()).getByRole('alert').textContent).toContain(en['failure.conflict'])
    await act(async () => { fireEvent.click(within(dialog()).getByRole('button', { name: 'Reload' })) })
    expect(read).toHaveBeenCalledTimes(2)
    expect(within(dialog()).getByLabelText<HTMLInputElement>('Description').value).toBe('Write release notes')
    expect(within(dialog()).queryByRole('alert')).toBeNull()
  })

  it('says why a skill could not be opened', async () => {
    const results: SkillReadResult[] = [
      { kind: 'failed', failure: { kind: 'failed', message: 'permission denied' } },
      { kind: 'failed', failure: { kind: 'not-editable' } },
      { kind: 'failed', failure: { kind: 'problems', problems: ['name-invalid'] } },
      { kind: 'failed', failure: { kind: 'unknown' } },
    ]
    const texts = ['The skill could not be opened: permission denied', en['failure.notEditable'], en['failure.unknown'], en['failure.unknown']]
    const read = vi.fn(async () => results.shift()!)
    renderPage(ready(), { read })
    for (const text of texts) {
      fireEvent.click(screen.getByRole('button', { name: 'Edit release-notes' }))
      await act(async () => {})
      expect(within(dialog()).getByRole('alert').textContent).toBe(text)
      expect(within(dialog()).getByRole('button', { name: 'Save' }).hasAttribute('disabled')).toBe(true)
      fireEvent.click(within(dialog()).getByRole('button', { name: 'Close' }))
    }
  })

  it('ignores a read that answers after the dialog closed', async () => {
    let answer: (result: SkillReadResult) => void = () => {}
    const read = vi.fn(() => new Promise<SkillReadResult>((resolve) => { answer = resolve }))
    renderPage(ready(), { read })
    fireEvent.click(screen.getByRole('button', { name: 'Edit release-notes' }))
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Cancel' }))
    await act(async () => { answer({ kind: 'read', document: DOCUMENT }) })
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('deletion', () => {
  it('asks first, then deletes the folder', async () => {
    const remove = vi.fn(async (): Promise<SkillRemoveResult> => ({ kind: 'removed' }))
    renderPage(ready(), { remove })
    fireEvent.click(screen.getByRole('button', { name: 'Delete release-notes' }))
    expect(within(dialog()).getByRole('heading', { name: 'Delete skill “release-notes”?' })).toBeTruthy()
    expect(dialog().textContent).toContain(`This deletes the folder ${ROOT}/release-notes with every file in it.`)
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Cancel' }))
    expect(remove).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Delete release-notes' }))
    await act(async () => { fireEvent.click(within(dialog()).getByRole('button', { name: 'Delete' })) })
    expect(remove).toHaveBeenCalledWith('release-notes')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('keeps the dialog open with the reason when the deletion fails', async () => {
    const remove = vi.fn<() => Promise<SkillRemoveResult>>()
      .mockResolvedValueOnce({ kind: 'failed', failure: { kind: 'failed', message: 'busy' } })
      .mockResolvedValueOnce({ kind: 'failed', failure: { kind: 'problems', problems: [] } })
    const fileless: ManagedSkill = { ...QUIET, path: undefined }
    renderPage(ready({ ...LIST, skills: [fileless] }), { remove })
    fireEvent.click(screen.getByRole('button', { name: 'Delete quiet' }))
    expect(dialog().textContent).toContain(`This deletes the folder ${ROOT} with every file in it.`)
    await act(async () => { fireEvent.click(within(dialog()).getByRole('button', { name: 'Delete' })) })
    expect(within(dialog()).getByRole('alert').textContent).toBe('The change failed: busy')
    await act(async () => { fireEvent.click(within(dialog()).getByRole('button', { name: 'Delete' })) })
    expect(within(dialog()).getByRole('alert').textContent).toBe(en['failure.unknown'])
  })
})
