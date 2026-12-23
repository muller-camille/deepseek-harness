/** The Oracle database row page on the Plugins page: the databases the tools query and the limits every query shares. */

import { useCallback, type ReactNode } from 'react'
import {
  SettingsListRow, type SettingsListPageCopyKey, type SettingsListPageInjected,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-plugin-manager/client'
import type { NS } from './locales.ts'
import { ORACLE_LIMITS } from './settings.ts'

/** Props of the row page. */
export type OracleSettingsProps = PropsRuntime<'plugins.row.config'> & PropsLocale<typeof NS> & InjectFace<SettingsListPageInjected>

/** The summary key for a number of databases. */
function summaryKey(count: number): 'summary.none' | 'summary.one' | 'summary.other' {
  if (count === 0) return 'summary.none'
  return count === 1 ? 'summary.one' : 'summary.other'
}

/**
 * Render the row page, or for the summary view the number of databases.
 * @param props - the Plugins page view, the staged page, its actions, and localized copy.
 * @returns the form, or the summary line; nothing while the Host does not serve the row.
 */
export function OracleSettings(props: OracleSettingsProps): ReactNode {
  const { t } = props
  const copy = useCallback((key: SettingsListPageCopyKey) => t(`settings.${key}`), [t])
  const summary = useCallback((count: number) => t(summaryKey(count), { count }), [t])
  const column = (field: 'id' | 'description' | 'connectString' | 'user' | 'passwordEnv') => ({
    field, label: t(`settings.${field}`), hint: t(`settings.${field}.hint`),
  })
  return (
    <SettingsListRow view={props.view} state={props.useListPage(value => value)} actions={props} copy={copy}
      summary={summary}
      list={{
        field: 'databases', label: t('settings.databases'), hint: t('settings.databases.hint'),
        nameColumn: 'id', unnamed: index => t('settings.unnamed', { number: index + 1 }),
        columns: [
          { ...column('id'), placeholder: t('settings.id.placeholder') },
          column('description'),
          { ...column('connectString'), placeholder: t('settings.connectString.placeholder') },
          column('user'),
          column('passwordEnv'),
          {
            field: 'password', label: t('settings.password'), hint: t('settings.password.hint'),
            secret: { configured: t('settings.password.stored'), unset: t('settings.password.missing'), invalid: t('settings.password.invalid') },
          },
        ],
      }}
      fields={ORACLE_LIMITS.map(field => ({ field, label: t(`settings.${field}`), hint: t(`settings.${field}.hint`), numeric: true }))} />
  )
}
