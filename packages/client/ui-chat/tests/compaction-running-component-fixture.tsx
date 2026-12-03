/** Production running compaction row for component units; registry integration uses SlotTestRuntime. */
import { createElement, type ComponentProps, type ReactNode } from 'react'
import type { PropsLocale, PropsRenderFactories } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { CompactionProgressOwnerProps, CompactionRunningInput } from '../src/client/contract/slots.ts'
import { CompactionRunningRow } from '../src/client/chat/CompactionRunningRow.tsx'

/**
 * Render the running compaction Factory with a stand-in for its progress slot.
 * @param t - Chat locale.
 * @param progress - progress slot content for one owner; omission renders an empty slot.
 * @returns a `renderFactorySlot` that accepts only the running compaction Factory.
 */
export function compactionRunningFactory(
  t: PropsLocale<'chat'>['t'],
  progress: (owner: CompactionProgressOwnerProps) => ReactNode = () => null,
): PropsRenderFactories['renderFactorySlot'] {
  return (name, input) => {
    if (name !== 'conversation.chat.compaction.running') throw new Error(`Unexpected compaction Factory: ${name}`)
    const renderSlot = (_key: string, owner: CompactionProgressOwnerProps) => progress(owner)
    const props = { ...input as CompactionRunningInput, renderSlot, t } as ComponentProps<typeof CompactionRunningRow>
    return createElement(CompactionRunningRow, props)
  }
}
