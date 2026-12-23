/** The MediaWiki row page on the Plugins page: the wikis the tools read and the limits every call shares. */

import { useCallback, type ReactNode } from 'react'
import {
  SettingsListRow, type SettingsListPageCopyKey, type SettingsListPageInjected,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-plugin-manager/client'
import type { NS } from './locales.ts'
import { WIKI_LIMITS } from './settings.ts'

/** Props of the row page. */
export type WikiSettingsProps = PropsRuntime<'plugins.row.config'> & PropsLocale<typeof NS> & InjectFace<SettingsListPageInjected>

/** The summary key for a number of wikis. */
function summaryKey(count: number): 'summary.none' | 'summary.one' | 'summary.other' {
  if (count === 0) return 'summary.none'
  return count === 1 ? 'summary.one' : 'summary.other'
}

/**
 * Render the row page, or for the summary view the number of wikis.
 * @param props - the Plugins page view, the staged page, its actions, and localized copy.
 * @returns the form, or the summary line; nothing while the Host does not serve the row.
 */
export function WikiSettings(props: WikiSettingsProps): ReactNode {
  const { t } = props
  const copy = useCallback((key: SettingsListPageCopyKey) => t(`settings.${key}`), [t])
  const summary = useCallback((count: number) => t(summaryKey(count), { count }), [t])
  const column = (field: 'id' | 'description' | 'apiUrl') => ({ field, label: t(`settings.${field}`), hint: t(`settings.${field}.hint`) })
  return (
    <SettingsListRow view={props.view} state={props.useListPage(value => value)} actions={props} copy={copy}
      summary={summary}
      list={{
        field: 'wikis', label: t('settings.wikis'), hint: t('settings.wikis.hint'),
        nameColumn: 'id', unnamed: index => t('settings.unnamed', { number: index + 1 }),
        columns: [
          { ...column('id'), placeholder: t('settings.id.placeholder') },
          column('description'),
          { ...column('apiUrl'), placeholder: t('settings.apiUrl.placeholder') },
        ],
      }}
      fields={WIKI_LIMITS.map(field => ({ field, label: t(`settings.${field}`), hint: t(`settings.${field}.hint`), numeric: true }))} />
  )
}
