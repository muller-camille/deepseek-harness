/** Dictionaries of the Skills page in every product locale. */
import type {} from '@deepseek-ai/dsh-client-ui-slots/client'

/** Locale namespace owned by the Skills page. */
export const NS = 'skillManager'

/** English Skills page strings. */
export const en = {
  'panel': 'Skills',
  'title': 'Skills',
  'summary': 'Skills are instructions the model loads when a task needs them. Create your own here; skills from projects, shared folders, and plugins are listed read-only.',
  'new': 'New skill',
  'search': 'Search skills',
  'loading': 'Loading skills',
  'error': 'The skills could not be loaded.',
  'retry': 'Retry',
  'incomplete': 'Some skill folders could not be read, so this list may be incomplete.',
  'empty': 'No skills yet. Create one to give the model reusable instructions.',
  'noMatch': 'No skills match “{query}”.',
  'group.own': 'Your skills',
  'group.ownHint': 'Saved in {root}',
  'group.ownEmpty': 'You have not created a skill yet.',
  'group.other': 'Other skills',
  'group.otherHint': 'Read-only here; change them where they come from.',
  'source.user-dsh': 'User folder',
  'source.user-agents': 'Shared agents folder',
  'source.project-dsh': 'Project',
  'source.project-agents': 'Project',
  'source.custom': 'Custom folder',
  'source.bundled': 'Built-in',
  'source.runtime': 'Plugin',
  'invoke.user': 'People can invoke it with /{name}',
  'invoke.model': 'Model',
  'invoke.modelHint': 'The model can load it when a task matches its description',
  'invoke.none': 'Nobody can invoke it',
  'edit': 'Edit',
  'editLabel': 'Edit {name}',
  'delete': 'Delete',
  'deleteLabel': 'Delete {name}',
  'deleteTitle': 'Delete skill “{name}”?',
  'deleteBody': 'This deletes the folder {folder} with every file in it. New conversations stop offering the skill.',
  'cancel': 'Cancel',
  'close': 'Close',
  'form.newTitle': 'New skill',
  'form.editTitle': 'Edit skill',
  'form.name': 'Name',
  'form.nameHint': 'Lowercase letters, digits, and hyphens, such as release-notes.',
  'form.nameLocked': 'The name is the skill’s folder name and cannot change.',
  'form.description': 'Description',
  'form.descriptionHint': 'The model reads this to decide when the skill applies.',
  'form.whenToUse': 'When to use',
  'form.whenToUseHint': 'Optional extra guidance about when the skill fits.',
  'form.body': 'Instructions',
  'form.bodyHint': 'Markdown the model follows after it loads the skill.',
  'form.userInvocable': 'People can invoke it with /name',
  'form.modelInvocable': 'The model can invoke it',
  'form.create': 'Create',
  'form.save': 'Save',
  'form.loading': 'Loading the skill',
  'problem.name-missing': 'Enter a name.',
  'problem.name-invalid': 'Use lowercase letters, digits, and single hyphens, such as release-notes.',
  'problem.name-taken': 'A skill with this name already exists.',
  'problem.description-missing': 'Enter a description.',
  'failure.conflict': 'This skill changed on disk after you opened it. Reload it to see the current version.',
  'failure.reload': 'Reload',
  'failure.notEditable': 'This skill can no longer be changed here; it was removed, renamed, or moved.',
  'failure.failed': 'The change failed: {message}',
  'failure.readFailed': 'The skill could not be opened: {message}',
  'failure.unknown': 'The app did not answer. Check the list to see whether the change was made.',
  'unlisted': 'Saved to {path}, but the skill list does not show it. Check that the filesystem skill provider reads this folder.',
  'dismiss': 'Dismiss',
} as const

/** Keys of the Skills page dictionary. */
export type SkillManagerKey = keyof typeof en

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    /** Skills page copy. */
    skillManager: SkillManagerKey
  }
}
