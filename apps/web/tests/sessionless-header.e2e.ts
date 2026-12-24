/** Global navigation before the first Session, through the shipped Web composition. */
import { chromium, type Browser } from 'playwright'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { launchWebScaffold, watchConsole, type WebScaffold } from './scaffold.ts'
import { newEnglishPage, saveFailureShot } from './support.ts'

let scaffold: WebScaffold
let browser: Browser

beforeAll(async () => {
  scaffold = await launchWebScaffold()
  browser = await chromium.launch()
})

afterAll(async () => {
  try { await browser?.close() }
  finally { await scaffold?.close() }
})

describe('navigation without a selected Session', () => {
  // The resident header keeps the blank-Session row height,
  // so the Hero centers below the same header before and after a Workspace is bound.
  it('keeps the blank-Session header height and sidebar access', async () => {
    const page = await newEnglishPage(browser)
    try {
      const tripwire = watchConsole(page)
      await page.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
      await page.getByRole('textbox', { name: 'Choose workspace', exact: true }).waitFor()
      const sessionHeader = page.locator('[data-slot="conversation.session.header"]')
      expect(await sessionHeader.count()).toBe(0)
      const header = page.locator('[data-slot="conversation.header"] > header')
      expect(await header.evaluate(element => element.getBoundingClientRect().height)).toBe(40)
      await page.getByRole('button', { name: 'Collapse sidebar', exact: true }).click()
      const reopen = page.getByRole('button', { name: 'Open sidebar', exact: true })
      await reopen.waitFor({ state: 'visible' })
      expect(await sessionHeader.count()).toBe(0)
      expect(await header.evaluate(element => element.getBoundingClientRect().height)).toBe(40)
      // The open label precedes both the column slide and the rail's mount animation.
      // Reverse the pointer action only after the rendered sidebar has settled.
      const sidebarSettled = () => page.locator('[data-sidebar-collapsed]').evaluate((frame: HTMLElement) =>
        Number.parseFloat(getComputedStyle(frame).gridTemplateColumns) === Number.parseFloat(frame.style.gridTemplateColumns)
        && frame.getAnimations({ subtree: true }).every(animation => animation.playState === 'finished' || animation.playState === 'idle'))
      await expect.poll(sidebarSettled, { timeout: 30_000 }).toBe(true)
      await reopen.click()
      await page.getByRole('button', { name: 'Collapse sidebar', exact: true }).waitFor({ state: 'visible' })
      expect(await sessionHeader.count()).toBe(0)
      expect(tripwire.pageErrors).toEqual([])
      expect(tripwire.warnings).toEqual([])
    } catch (error) {
      await saveFailureShot(page, 'sessionless-header')
      throw error
    } finally {
      await page.close()
    }
  })
})
