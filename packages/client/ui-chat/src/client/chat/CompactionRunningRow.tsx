/** Running compaction row with its own clock, isolated from the transcript's render cycle. */
import { memo, useEffect, useMemo, useState } from 'react'
import type { FactoryComponentPropsOf } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { CompactionProgressOwnerProps } from '../contract/slots.ts'
import { CommandStatusRow } from './CommandStatusRow.tsx'
import { formatRunDuration, LIVE_RUN_CLOCK_INTERVAL_MS } from './message-chrome.ts'

/**
 * Show a running compaction with the time since it started, refreshed every second without announcing ticks,
 * followed by the progress entries features contribute.
 * @param props - Row title, compaction start time (a clock ahead of the Host's shows zero rather than a negative
 * time), localized copy, and the progress slot renderer.
 * @returns the running command status row.
 */
export const CompactionRunningRow = memo(function CompactionRunningRow({
  title, startedAt, renderSlot, t,
}: FactoryComponentPropsOf<'conversation.chat.compaction.running'>) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    setNow(Date.now())
    const timer = setInterval(() => { setNow(Date.now()) }, LIVE_RUN_CLOCK_INTERVAL_MS)
    return () => { clearInterval(timer) }
  }, [startedAt])
  const owner = useMemo<CompactionProgressOwnerProps>(() => ({ startedAt }), [startedAt])
  const progress = useMemo(() => renderSlot('conversation.chat.compaction.progress', owner), [owner, renderSlot])
  const duration = formatRunDuration(Math.max(0, now - startedAt), t).map(part => part.text).join('')
  return <CommandStatusRow title={title} state="running" summary={t('message.compaction.runningFor', { duration })}
    body={null} progress={progress} t={t} />
})
