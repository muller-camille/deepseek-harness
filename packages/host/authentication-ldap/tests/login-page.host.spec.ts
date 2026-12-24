import { describe, expect, it } from 'vitest'
import { loginPage, loginTextFor } from '../src/login-page.ts'

describe('sign-in page', () => {
  it('renders English for every Accept-Language header', () => {
    for (const header of [undefined, '*, it;q=0.9', 'it, pt-BR;q=0.8', 'zh-CN', 'en-GB']) {
      const text = loginTextFor(header)
      expect(text.lang).toBe('en')
      expect(text.title).toBe('Sign in to Harness')
      expect(Object.values(text).every((value: string) => value.length > 0)).toBe(true)
    }
  })

  it('renders an escaped form with a nonce-only style policy', () => {
    const page = loginPage({ text: loginTextFor('en'), username: '"><x', message: { kind: 'notice', text: '<b>' } }, 200)
    expect(page.body).toContain('value="&#34;&#62;&#60;x"')
    expect(page.body).toContain('<p class="notice" role="status">&#60;b&#62;</p>')
    const nonce = /style nonce="([^"]+)"/u.exec(page.body)?.[1]
    expect(page.headers['content-security-policy']).toBe(`default-src 'none'; style-src 'nonce-${String(nonce)}'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`)
    expect(page.headers['referrer-policy']).toBe('same-origin')
    expect(loginPage({ text: loginTextFor('en') }, 200).body).not.toContain('role=')
  })
})
