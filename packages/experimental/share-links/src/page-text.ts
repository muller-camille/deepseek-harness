/** Viewer-facing text of the public share pages, chosen from the viewer's `Accept-Language`. */

/** Every string a public share page shows. */
export interface PageText {
  /** BCP 47 tag written to the page's `lang` attribute. */
  readonly lang: string
  readonly sharedConversation: string
  readonly sharedFolder: string
  readonly sharedFile: string
  readonly liveUpdates: string
  readonly revoked: string
  readonly notShared: string
  readonly unavailable: string
  readonly emptyFolder: string
  /** Contains `{count}`. */
  readonly moreEntries: string
  readonly name: string
  readonly size: string
  readonly parentFolder: string
}

const en: PageText = {
  lang: 'en',
  sharedConversation: 'Shared conversation · read-only',
  sharedFolder: 'Shared folder · read-only',
  sharedFile: 'Shared file · read-only',
  liveUpdates: 'This page updates as the conversation continues.',
  revoked: 'This link is no longer shared.',
  notShared: 'This link is not shared.',
  unavailable: 'This conversation cannot be read right now. Try again later.',
  emptyFolder: 'This folder is empty.',
  moreEntries: '{count} more entries are not shown.',
  name: 'Name',
  size: 'Size',
  parentFolder: 'Parent folder',
}

const TEXT: ReadonlyMap<string, PageText> = new Map(Object.entries({
  en,
}))

/**
 * Choose page text from an `Accept-Language` header: the first listed language with a dictionary, by its primary
 * subtag and in the header's order, else English. Quality weights are not compared.
 * @param header - the request's `Accept-Language` value, if any.
 * @returns the dictionary for the chosen language.
 */
export function pageTextFor(header: string | null): PageText {
  for (const range of header?.split(',') ?? []) {
    const match = /^\s*([A-Za-z]+)/u.exec(range)
    const text = match === null ? undefined : TEXT.get(String(match[1]).toLowerCase())
    if (text !== undefined) return text
  }
  return en
}
