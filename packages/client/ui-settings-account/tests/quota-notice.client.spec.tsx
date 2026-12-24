// @vitest-environment jsdom
/** Account take-over of the frame-wide quota notice. */
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { GlobalStandardProps } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { QuotaNoticeOwnerProps } from '@deepseek-ai/dsh-client-ui-chat/client'
import type {} from '../src/client/index.ts'
import { AccountQuotaNotice } from '../src/client/AccountQuotaNotice.tsx'
import { en, type AccountKey } from '../src/client/locales.ts'

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

/** Notice copy supplied by the Chat-owned host; this entry never restates it. */
const noticeMessage = 'Request quota exhausted.'

it('shows the claimed notice as a timed Toast without buttons and dismisses it when the Toast ends', () => {
  vi.useFakeTimers()
  let live = true
  let rerender = () => {}
  const dismiss = vi.fn(() => { live = false; rerender() })
  const owner: QuotaNoticeOwnerProps = { code: 'ACCOUNT_QUOTA', message: noticeMessage, dismiss, keepOpen: vi.fn(() => () => {}) }
  const element = () => live
    ? <AccountQuotaNotice {...({} as GlobalStandardProps)} {...owner} matched={owner} t={key => en[key as AccountKey]} />
    : null
  const rendered = render(element())
  rerender = () => { rendered.rerender(element()) }
  expect(screen.getByRole('alert').textContent).toBe(noticeMessage)
  expect(screen.queryByRole('button')).toBeNull()
  expect(owner.keepOpen).not.toHaveBeenCalled()
  act(() => { vi.runAllTimers() })
  expect(dismiss).toHaveBeenCalledOnce()
  expect(screen.queryByRole('alert')).toBeNull()
})
