/** Account-owned take-over of the frame-wide quota notice for account balances. */
import { Toast, IconWarningOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { QuotaNoticeOwnerProps } from '@deepseek-ai/dsh-client-ui-chat/client'

type AccountQuotaNoticeProps = PropsRuntime<'shell.quota-notice'>
  & { matched: QuotaNoticeOwnerProps }
  & PropsLocale<'settings.account'>

/**
 * @param props - the claimed notice.
 * @returns the warning Toast that dismisses the notice when it ends.
 */
export function AccountQuotaNotice({ matched }: AccountQuotaNoticeProps) {
  const { dismiss, message } = matched
  return <Toast text={message} icon={<IconWarningOutlineRegular size={18} />} onDone={dismiss} />
}
