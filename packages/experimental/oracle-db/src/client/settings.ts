/** The fields of the Oracle database row page, checked by the same rules as the Host schema. */

import { settingsNumberField, settingsTextField, type SettingsListPageSpec } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { CREDENTIAL_REF, DATABASE_ID, LIMITS, suggestedPasswordEnv, type OracleLimit } from '../settings-rules.ts'

/** The limits in the order the page shows them. */
export const ORACLE_LIMITS: readonly OracleLimit[] = ['maxRows', 'queryTimeoutMs', 'poolMax', 'maxCellChars', 'maxOutputChars']

/** The databases list with its write-only password column, and the limits under it. */
export const ORACLE_SETTINGS: SettingsListPageSpec = {
  list: {
    field: 'databases',
    columns: [
      { ...settingsTextField('id', { required: true, pattern: DATABASE_ID }), unique: true },
      settingsTextField('description'),
      settingsTextField('connectString', { required: true }),
      settingsTextField('user', { required: true }),
      { ...settingsTextField('passwordEnv', { required: true, pattern: CREDENTIAL_REF }), suggest: { from: 'id', value: suggestedPasswordEnv } },
    ],
    secrets: [{ field: 'password', ref: 'passwordEnv' }],
  },
  fields: ORACLE_LIMITS.map(field => settingsNumberField(field, { min: LIMITS[field].min, max: LIMITS[field].max, integer: true })),
}
