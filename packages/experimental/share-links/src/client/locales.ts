/** Locale namespace owned by the share-links browser plugin. */
export const NS = 'share-links'

/** English share-links strings. */
export const en = {
  'menu.share': 'Share read-only link',
  'dialog.title': 'Share read-only link',
  'dialog.listTitle': 'Shared links',
  'dialog.close': 'Close',
  'dialog.done': 'Done',
  'dialog.creating': 'Creating link...',
  'dialog.createFailed': 'Could not create the link. Try again.',
  'dialog.revoked': 'This link no longer works.',
  'dialog.sessionDescription': 'Anyone who can reach this server with the link can read this conversation. New messages appear as they arrive.',
  'dialog.fileDescription': 'Anyone who can reach this server with the link can open this file. Later changes to it appear on reload.',
  'dialog.folderDescription': 'Anyone who can reach this server with the link can browse this folder and open its index.html. Hidden files and folders are not shared.',
  'dialog.linkLabel': 'Read-only link',
  'dialog.copy': 'Copy link',
  'dialog.copied': 'Copied',
  'dialog.copyFailed': 'Could not write to the clipboard.',
  'dialog.open': 'Open',
  'dialog.stop': 'Stop sharing',
  'dialog.stopFailed': 'Could not stop sharing. Try again.',
  'dialog.all': 'All shared links',
  'dialog.loading': 'Loading shared links...',
  'dialog.listFailed': 'Could not load the shared links. Try again.',
  'dialog.empty': 'Nothing is shared.',
  'kind.session': 'Conversation',
  'kind.file': 'File',
  'kind.folder': 'Folder',
} as const

/** Stable keys of the share-links dictionaries. */
export type ShareLinksKey = keyof typeof en
