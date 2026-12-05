/** Sidebar foot action showing the signed-in directory user and signing the browser out. */
import type { ReactNode } from 'react'
import clsx from 'clsx'
import type { ObservableSnapshot } from '@deepseek-ai/dsh-client-store'
import { IconUserOutlineRegular, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import { LOGOUT_ROUTE } from '../routes.ts'
import type { NS } from './locales.ts'
import css from './SignOut.module.css'

/** The signed-in username bound into the sidebar entry; null hides the action. */
export interface SignOutInjected {
  hooks: { ldapUser: ObservableSnapshot<string | null> }
}

/** Props of the sidebar foot action. */
export type SignOutProps = PropsRuntime<'sidebar.footer.action'> & PropsLocale<typeof NS> & InjectFace<SignOutInjected>

/**
 * Render the sign-out control: a full row in the wide sidebar, an icon with a tooltip in the rail. Submitting posts
 * to the sign-out route, which clears the session cookie and opens the sign-in page.
 * @param props - column state, the signed-in username, and localized copy.
 * @returns the control, or null while no directory user is signed in.
 */
export function SignOut({ wide, useLdapUser, t }: SignOutProps): ReactNode {
  const username = useLdapUser(value => value)
  if (username === null) return null
  const signedIn = t('signedInAs', { username })
  const button = (
    <button type="submit" className={clsx(css.trigger, !wide && css.rail)} aria-label={`${t('signOut')} (${signedIn})`}>
      <IconUserOutlineRegular size={16} />
      {wide && <span className={css.label}><span>{t('signOut')}</span><span className={css.user}>{username}</span></span>}
    </button>
  )
  return (
    <form method="post" action={LOGOUT_ROUTE} className={css.form}>
      {wide ? button : <Tooltip label={signedIn} side="right">{button}</Tooltip>}
    </form>
  )
}
