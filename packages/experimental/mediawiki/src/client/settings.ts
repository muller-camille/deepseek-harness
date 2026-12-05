/** The fields of the MediaWiki row page, checked by the same rules as the Host schema. */

import { settingsNumberField, settingsTextField, type SettingsListPageSpec } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { apiUrlProblem, LIMITS, WIKI_ID, type WikiLimit } from '../settings-rules.ts'

/** The limits in the order the page shows them. */
export const WIKI_LIMITS: readonly WikiLimit[] = ['searchLimit', 'maxContentChars', 'timeoutMs']

/** The wikis list and the limits under it. */
export const WIKI_SETTINGS: SettingsListPageSpec = {
  list: {
    field: 'wikis',
    columns: [
      { ...settingsTextField('id', { required: true, pattern: WIKI_ID }), unique: true },
      settingsTextField('description'),
      settingsTextField('apiUrl', { required: true, check: text => apiUrlProblem(text) === undefined }),
    ],
  },
  fields: WIKI_LIMITS.map(field => settingsNumberField(field, { min: LIMITS[field].min, max: LIMITS[field].max, integer: true })),
}
