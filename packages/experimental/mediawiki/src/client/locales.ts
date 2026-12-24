/** Locale namespace owned by the MediaWiki browser plugin. */
export const NS = 'mediawiki'

/** English MediaWiki settings strings. */
export const en = {
  'summary.none': 'No wikis',
  'summary.one': '1 wiki',
  'summary.other': '{count} wikis',
  'settings.unavailable': 'Wiki settings are unavailable while this plugin is off.',
  'settings.readOnly': 'This deployment stores settings read-only.',
  'settings.saveFailed': 'The deployment did not accept these values; they were left for you to correct.',
  'settings.save': 'Save',
  'settings.saving': 'Saving…',
  'settings.wikis': 'Wikis',
  'settings.wikis.hint': 'The tools can search and read each wiki listed here; the model chooses one by its id.',
  'settings.empty': 'No wikis yet. Add one to offer the wiki tools.',
  'settings.add': 'Add wiki',
  'settings.remove': 'Remove',
  'settings.unnamed': 'Wiki {number}',
  'settings.id': 'Id',
  'settings.id.hint': 'Starts with a letter; letters, digits, _ and - only. Each wiki needs its own id.',
  'settings.id.placeholder': 'enwiki',
  'settings.description': 'Description',
  'settings.description.hint': 'Optional. What the wiki covers, so the model picks the right one.',
  'settings.apiUrl': 'API address',
  'settings.apiUrl.hint': 'The http(s) address of the wiki\'s api.php, without a query or a user name.',
  'settings.apiUrl.placeholder': 'http://wiki.intranet/w/api.php',
  'settings.timeoutMs': 'Request timeout (ms)',
  'settings.timeoutMs.hint': 'Limit for each request to a wiki, from 1000 to 120000.',
  'settings.maxContentChars': 'Article limit (characters)',
  'settings.maxContentChars.hint': 'Most characters one article read returns.',
  'settings.searchLimit': 'Search results',
  'settings.searchLimit.hint': 'Default and most results one search returns, from 1 to 50.',
  'settings.invalid': 'Enter a value this field accepts.',
  'settings.repeated': 'Another wiki already uses this id.',
  'settings.overridden': 'Changed',
  'settings.reset': 'Reset',
} as const

/** Keys of the MediaWiki dictionary. */
export type MediaWikiKey = keyof typeof en
