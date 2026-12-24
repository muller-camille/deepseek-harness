// @vitest-environment jsdom

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { RunningIndicator } from '../src/client/chat/RunningIndicator.tsx'

afterEach(cleanup)

describe('RunningIndicator', () => {
  it('renders one decorative arc in the text color without inline styles or SMIL', () => {
    const view = render(<RunningIndicator />)
    const icon = view.container.firstElementChild!
    expect(icon.tagName).toBe('SPAN')
    expect(icon.getAttribute('aria-hidden')).toBe('true')
    expect(icon.children).toHaveLength(1)
    const svg = icon.querySelector('svg')!
    expect(svg.getAttribute('viewBox')).toBe('0 0 16 16')
    expect(svg.querySelectorAll('path')).toHaveLength(1)
    expect(svg.querySelector('path')?.getAttribute('stroke')).toBe('currentColor')
    expect(view.container.querySelector('animate')).toBeNull()
    expect(view.container.querySelector('[style]')).toBeNull()
  })

  it('turns the arc only without a reduced-motion or forced-colors preference', () => {
    const css = readFileSync(resolve(import.meta.dirname, '../src/client/chat/ChatView.module.css'), 'utf8')
    const motion = css.indexOf('@media (prefers-reduced-motion: no-preference) and (forced-colors: none) {\n  .runningSpinner {')
    expect(motion).toBeGreaterThan(-1)
    expect(css.slice(motion)).toMatch(/animation: spinner-turn 0\.9s linear infinite;/)
    expect(css.slice(0, motion)).not.toMatch(/spinner-turn/)
    expect(css).toMatch(/@keyframes spinner-turn \{\n {2}to \{\n {4}transform: rotate\(360deg\);/)
  })
})
