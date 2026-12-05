/** The fields of the compaction progress row page, checked by the same rules as the Host schema. */

import { settingsNumberField, settingsTextField, type SettingsListPageSpec } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { CREDENTIAL_REF, LIMITS, PROGRESS_URL, PROVIDER, type ProgressLimit } from '../settings-rules.ts'

/** The timings in the order the page shows them. */
export const PROGRESS_LIMITS: readonly ProgressLimit[] = ['pollIntervalMs', 'requestTimeoutMs']

/** The servers list with its write-only API key column, and the timings under it. */
export const PROGRESS_SETTINGS: SettingsListPageSpec = {
  list: {
    field: 'servers',
    columns: [
      { ...settingsTextField('provider', { required: true, pattern: PROVIDER }), unique: true },
      settingsTextField('progressUrl', { required: true, pattern: PROGRESS_URL }),
      settingsTextField('apiKeyEnv', { pattern: CREDENTIAL_REF }),
    ],
    secrets: [{ field: 'apiKey', ref: 'apiKeyEnv' }],
  },
  fields: PROGRESS_LIMITS.map(field => settingsNumberField(field, { min: LIMITS[field].min, max: LIMITS[field].max, integer: true })),
}
