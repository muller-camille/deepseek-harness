/** Running automatic compaction row with its own clock, isolated from the transcript's render cycle. */
import { memo, useEffect, useState } from 'react'
import type { ChatViewSlotProps } from '../contract/slots.ts'
import { CommandStatusRow } from './CommandStatusRow.tsx'
import { formatRunDuration, LIVE_RUN_CLOCK_INTERVAL_MS } from './message-chrome.ts'

interface CompactionRunningRowProps {
  readonly title: string
  /** `compaction/start` event time; a clock ahead of the Host's shows zero rather than a negative time. */
  readonly startedAt: number
  readonly t: ChatViewSlotProps['t']
}

/**
 * Show a running compaction with the time since it started, refreshed every second without announcing ticks.
 * @param props - Row title, compaction start time, and localized copy.
 * @returns the running command status row.
 */
export const CompactionRunningRow = memo(function CompactionRunningRow({ title, startedAt, t }: CompactionRunningRowProps) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    setNow(Date.now())
    const timer = setInterval(() => { setNow(Date.now()) }, LIVE_RUN_CLOCK_INTERVAL_MS)
    return () => { clearInterval(timer) }
  }, [startedAt])
  const duration = formatRunDuration(Math.max(0, now - startedAt), t).map(part => part.text).join('')
  return <CommandStatusRow title={title} state="running" summary={t('message.compaction.runningFor', { duration })} body={null} t={t} />
})
