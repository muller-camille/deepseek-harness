import { describe, expect, it } from 'vitest'
import { pageTextFor } from '../src/page-text.ts'
import { escapeHtml, fileHeaders, htmlPage, noticeResponse, pageHeaders, pageNonce, renderMarkdown } from '../src/page.ts'

describe('pageTextFor', () => {
  it('chooses English for every Accept-Language header', () => {
    for (const header of [null, '', 'fr-CA,fr;q=0.9,en;q=0.8', 'it-IT, ZH-Hans;q=0.5', 'constructor, toString', 'en-GB']) {
      const text = pageTextFor(header)
      expect(text.lang).toBe('en')
      expect(text.parentFolder).toBe('Parent folder')
      expect(text.moreEntries).toContain('{count}')
      expect(Object.values(text).every((value: string) => value.length > 0)).toBe(true)
    }
  })
})

describe('page rendering', () => {
  it('escapes HTML text and attributes', () => {
    expect(escapeHtml('<a href="x">\'&\'</a>')).toBe('&#60;a href=&#34;x&#34;&#62;&#39;&#38;&#39;&#60;/a&#62;')
  })

  it('renders GFM without raw HTML or unsafe links', async () => {
    const html = await renderMarkdown('- [x] done\n\n<iframe src="x"></iframe>\n\n[a](javascript:alert(1)) ~~old~~ https://example.test')
    expect(html).toContain('type="checkbox"')
    expect(html).toContain('&lt;iframe')
    expect(html).toContain('<del>old</del>')
    expect(html).toContain('<a href="https://example.test">')
    expect(html).not.toContain('javascript:')
  })

  it('sandboxes generated pages and files and admits only the page nonce', () => {
    const nonce = pageNonce()
    expect(nonce).toMatch(/^[A-Za-z0-9+/]{22}==$/u)
    const plain = pageHeaders(nonce, false)
    const policy = plain.get('content-security-policy') ?? ''
    expect(policy.startsWith('sandbox allow-scripts')).toBe(true)
    expect(policy).not.toContain('allow-same-origin')
    expect(policy).toContain(`style-src 'nonce-${nonce}'`)
    expect(policy).not.toContain('script-src')
    expect(pageHeaders(nonce, true).get('content-security-policy')).toContain(`script-src 'nonce-${nonce}'; connect-src 'self'`)
    for (const headers of [plain, fileHeaders('image/png')]) {
      expect(Object.fromEntries(headers)).toMatchObject({
        'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff',
        'access-control-allow-origin': '*',
      })
    }
    expect(fileHeaders('image/png').get('content-security-policy')).not.toContain('allow-same-origin')
    expect(fileHeaders('image/png').get('content-type')).toBe('image/png')
  })

  it('writes the page shell with an optional detail and nonce-bearing script', () => {
    const text = pageTextFor('en')
    const bare = htmlPage({ text, title: '<t>', banner: 'b', body: '<p>x</p>', nonce: 'n' })
    expect(bare).toContain('<html lang="en">')
    expect(bare).toContain('<title>&#60;t&#62;</title>')
    expect(bare).toContain('<style nonce="n">')
    expect(bare).not.toContain('<script')
    expect(bare).not.toContain('id="detail"')
    const scripted = htmlPage({ text, title: 't', banner: 'b', detail: 'live', body: '', mainAttributes: ' data-version="3"', script: 'run()', nonce: 'n' })
    expect(scripted).toContain('<span id="detail">live</span>')
    expect(scripted).toContain('<main data-version="3">')
    expect(scripted).toContain('<script nonce="n">run()</script>')
  })

  it('answers a notice page with its status', async () => {
    const response = noticeResponse(pageTextFor('en'), 'gone', 404)
    expect(response.status).toBe(404)
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8')
    expect(await response.text()).toContain('<p class="notice">gone</p>')
  })
})
