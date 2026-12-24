// @vitest-environment jsdom
/**
 * `useAnchoredMaxHeight` clamps a bottom-anchored overlay to the space above
 * its bottom edge, keeping a 12px viewport margin unless the caller raises it.
 */
import { useRef } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import { useAnchoredMaxHeight } from '../src/client/useAnchoredMaxHeight.ts'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

/** Render the hook against an element whose bottom edge sits at `bottom`. */
function Probe({ cap, margin }: { cap: number; margin?: number }) {
  const ref = useRef<HTMLDivElement>(null)
  const maxHeight = useAnchoredMaxHeight(ref, cap, 0, margin)
  return <div ref={ref} data-testid="probe" data-max-height={maxHeight} />
}

/** Pin jsdom's zero-size layout to a fixed bottom edge. */
function stubBottom(bottom: number): void {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
    new DOMRect(0, bottom - 100, 200, 100),
  )
}

describe('useAnchoredMaxHeight', () => {
  it('clamps to the space above the bottom edge minus the 12px margin', () => {
    stubBottom(300)
    const { getByTestId } = render(<Probe cap={400} />)
    expect(getByTestId('probe').dataset.maxHeight).toBe('288')
  })

  it('keeps a caller-raised margin', () => {
    stubBottom(300)
    const { getByTestId } = render(<Probe cap={400} margin={84} />)
    expect(getByTestId('probe').dataset.maxHeight).toBe('216')
  })

  it('never exceeds the design cap', () => {
    stubBottom(300)
    const { getByTestId } = render(<Probe cap={100} />)
    expect(getByTestId('probe').dataset.maxHeight).toBe('100')
  })
})
