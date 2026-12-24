/**
 * The review page's stylesheet: where the page shows one column, the detail's header folds; beside the list it never
 * does. jsdom lays nothing out, so these rules are read as text; the Web end-to-end suite measures the rendered result.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const stylesheet = readFileSync(resolve(import.meta.dirname, '../src/client/review-page/ReviewPage.module.css'), 'utf8')

describe('ReviewPage stylesheet', () => {
  it('names the page on a control only while the detail bar has room for the name', () => {
    expect(stylesheet).toMatch(/\n\.namedButton \{[^}]*width: auto;[^}]*white-space: nowrap;\s*\}/)
    const narrow = /@container forge-review-bar \(max-width: 520px\) \{([\s\S]*?)\n\}/.exec(stylesheet)?.[1] ?? ''
    expect(narrow).toMatch(/\.namedButton \{\s*width: 28px;\s*padding: 0;\s*\}/)
    expect(narrow).toMatch(/\.pageName \{\s*display: none;\s*\}/)
  })
})

describe('ReviewPage stylesheet where the page shows one column', () => {
  /** The bodies of the blocks that apply while the page is at most 880px wide. */
  const single = [...stylesheet.matchAll(/@container forge-review \(max-width: 880px\) \{([\s\S]*?)\n\}/g)].map(match => match[1] ?? '').join('\n')
  const reducedMotion = /@media \(prefers-reduced-motion: reduce\) \{[\s\S]*?\n\}/g
  /** The sheet without those blocks: what also applies beside the list. */
  const everywhere = stylesheet.replace(/@container forge-review \(max-width: 880px\) \{[\s\S]*?\n\}/g, '')

  it('folds the header to its bar and tabs, and shows the fold button, only in that layout', () => {
    expect(single).toMatch(/\.foldToggle \{\s*display: inline-flex;\s*\}/)
    expect(single).toMatch(/\.detailHeader\[data-folded\] \.headerFold \{\s*grid-template-rows: 0fr;\s*\}/)
    // The merge action leaves the bar, which then fits one row; the folded title leaves the tab order.
    expect(single).toMatch(/\.detailHeader\[data-folded\] \.primary \{\s*display: none;\s*\}/)
    expect(single).toMatch(/\.detailHeader\[data-folded\] \.headerFoldBody \{\s*visibility: hidden;/)
    // Beside the list the button is not drawn and no rule reads the fold, apart from the one that takes its motion away.
    expect(everywhere).toMatch(/\n\.foldToggle \{\s*display: none;\s*\}/)
    expect(everywhere.replace(reducedMotion, '')).not.toContain('data-folded')
    expect(everywhere.match(reducedMotion)?.join('')).toMatch(/\.headerFold,\s*\.detailHeader\[data-folded\] \.headerFoldBody \{\s*transition: none;\s*\}/)
  })

  it('keeps the title block at its own height while unfolded', () => {
    // One grid row of the content's height, which the fold runs to nothing.
    expect(everywhere).toMatch(/\n\.headerFold \{\s*display: grid;\s*grid-template-rows: 1fr;\s*\}/)
    expect(everywhere).toMatch(/\n\.headerFoldBody \{\s*min-height: 0;\s*\}/)
  })
})
