/** Original-file actions and completion feedback. */

/** File-action dictionary keys. */
export type FileActionKey = keyof typeof en

/** en file-action labels. */
export const en = {
  'menu.copied': 'Copied',
  'menu.copyImage': 'Copy image',
  'menu.download': 'Download',
  'menu.saveFailed': 'Could not save. Check the source and destination, then retry.',
  'menu.copyFailed': 'Could not copy. Check that the content is available, then retry.',
  'menu.downloadStarted': 'Download started',
} satisfies Record<string, string>
