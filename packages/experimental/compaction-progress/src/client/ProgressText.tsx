/** Progress text the running compaction row shows after its elapsed time. */

import { memo } from 'react'
import type { ObservableSnapshot } from '@deepseek-ai/dsh-client-store'
import { assertNever } from '@deepseek-ai/dsh-util-values'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { CompactionProgress, ServerReading } from '../types.ts'

/** Business face of the progress entry. */
export interface ProgressTextInjected {
  hooks: {
    /** The Session's latest compaction progress, read from the Host while subscribed. */
    compactionProgress: ObservableSnapshot<CompactionProgress | null>
  }
  /**
   * Group a count's digits for the active language.
   * @param value - whole count.
   * @returns the grouped digits.
   */
  formatCount: (value: number) => string
}

/** Props of the progress entry. */
export type ProgressTextProps = PropsRuntime<'conversation.chat.compaction.progress'>
  & InjectFace<ProgressTextInjected>
  & PropsLocale<'compaction-progress'>

/**
 * Show where the summary request is on the model server; a reading of a request sent before this compaction
 * started shows nothing.
 * @param props - compaction start, the Session's progress, count formatting, and localized copy.
 * @returns one inline element, or null without a current reading.
 */
export const ProgressText = memo(function ProgressText({ startedAt, useCompactionProgress, formatCount, t }: ProgressTextProps) {
  const reading = useCompactionProgress(progress => progress !== null && progress.sentAt >= startedAt ? progress.reading : null)
  if (reading === null) return null
  return <span data-compaction-progress={reading.state}>{describeReading(reading, formatCount, t)}</span>
})

/**
 * Describe one reading.
 * @param reading - the reading.
 * @param formatCount - digit grouping for the active language.
 * @param t - progress copy.
 * @returns the localized text.
 */
export function describeReading(reading: ServerReading, formatCount: (value: number) => string, t: ProgressTextProps['t']): string {
  switch (reading.state) {
    case 'waiting':
      return reading.queuedRequests > 0
        ? t('progress.waitingQueued', { count: formatCount(reading.queuedRequests) })
        : t('progress.waiting')
    case 'reading': {
      if (reading.totalTokens === 0) return t('progress.readingStart')
      const counts = { done: formatCount(reading.doneTokens), total: formatCount(reading.totalTokens) }
      return reading.etaMs === null
        ? t('progress.reading', counts)
        : t('progress.readingLeft', { ...counts, left: describeTimeLeft(reading.etaMs, t) })
    }
    case 'writing':
      return t('progress.writing', { tokens: formatCount(reading.tokens) })
    case 'loading':
      return t('progress.loading')
    case 'unavailable': {
      const { failure } = reading
      switch (failure.reason) {
        case 'http': return t('progress.unavailable.http', { status: failure.status })
        case 'timeout': return t('progress.unavailable.timeout')
        case 'network': return t('progress.unavailable.network')
        case 'invalid': return t('progress.unavailable.invalid')
        case 'credential': return t('progress.unavailable.credential')
        /* v8 ignore next -- ProgressFailure.reason is a closed union */
        default: return assertNever(failure, 'ProgressFailure.reason')
      }
    }
    /* v8 ignore next -- ServerReading.state is a closed union */
    default: return assertNever(reading, 'ServerReading.state')
  }
}

/**
 * Round a remaining time for display: seconds under a minute, whole minutes (at least one) under an hour, then
 * hours and minutes.
 * @param ms - time left.
 * @param t - duration copy.
 * @returns the localized duration.
 */
export function describeTimeLeft(ms: number, t: ProgressTextProps['t']): string {
  const seconds = Math.ceil(ms / 1000)
  if (seconds < 60) return t('duration.seconds', { seconds })
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return t('duration.minutes', { minutes })
  return t('duration.hours', { hours: Math.floor(minutes / 60), minutes: minutes % 60 })
}
