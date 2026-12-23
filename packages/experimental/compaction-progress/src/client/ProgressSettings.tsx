/** The compaction progress row page on the Plugins page: the model servers to read and the timings of each reading. */

import { useCallback, type ReactNode } from 'react'
import {
  SettingsListRow, type SettingsListPageCopyKey, type SettingsListPageInjected,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-plugin-manager/client'
import type { NS } from './locales.ts'
import { PROGRESS_LIMITS } from './settings.ts'

/** Props of the row page. */
export type ProgressSettingsProps = PropsRuntime<'plugins.row.config'> & PropsLocale<typeof NS> & InjectFace<SettingsListPageInjected>

/**
 * Pick the summary copy for a number of servers.
 * @param count - the number of servers.
 * @returns the copy key.
 */
function summaryKey(count: number): 'summary.none' | 'summary.one' | 'summary.other' {
  if (count === 0) return 'summary.none'
  if (count === 1) return 'summary.one'
  return 'summary.other'
}

/**
 * Render the row page, or for the summary view the number of servers.
 * @param props - the Plugins page view, the staged page, its actions, and localized copy.
 * @returns the form, or the summary line; nothing while the Host does not serve the row.
 */
export function ProgressSettings(props: ProgressSettingsProps): ReactNode {
  const { t } = props
  const copy = useCallback((key: SettingsListPageCopyKey) => t(`settings.${key}`), [t])
  const summary = useCallback((count: number) => t(summaryKey(count), { count }), [t])
  const column = (field: 'provider' | 'progressUrl' | 'apiKeyEnv') => ({ field, label: t(`settings.${field}`), hint: t(`settings.${field}.hint`) })
  return (
    <SettingsListRow view={props.view} state={props.useListPage(value => value)} actions={props} copy={copy}
      summary={summary}
      list={{
        field: 'servers', label: t('settings.servers'), hint: t('settings.servers.hint'),
        nameColumn: 'provider', unnamed: index => t('settings.unnamed', { number: index + 1 }),
        columns: [
          { ...column('provider'), placeholder: t('settings.provider.placeholder') },
          { ...column('progressUrl'), placeholder: t('settings.progressUrl.placeholder') },
          column('apiKeyEnv'),
          {
            field: 'apiKey', label: t('settings.apiKey'), hint: t('settings.apiKey.hint'),
            secret: { configured: t('settings.apiKey.stored'), unset: t('settings.apiKey.missing'), invalid: t('settings.apiKey.invalid') },
          },
        ],
      }}
      fields={PROGRESS_LIMITS.map(field => ({ field, label: t(`settings.${field}`), hint: t(`settings.${field}.hint`), numeric: true }))} />
  )
}
