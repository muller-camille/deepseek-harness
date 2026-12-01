import { describe, expect, it } from 'vitest'
import { loginPage, loginTextFor } from '../src/login-page.ts'

describe('sign-in page', () => {
  it('chooses the first listed language with a dictionary, else English', () => {
    expect(loginTextFor(undefined).lang).toBe('en')
    expect(loginTextFor('*, it;q=0.9').lang).toBe('en')
    expect(loginTextFor('it, pt-BR;q=0.8').lang).toBe('pt')
    for (const lang of ['zh', 'en', 'ja', 'es', 'fr', 'de', 'ru', 'pt']) {
      const text = loginTextFor(lang)
      expect(text.lang).toBe(lang)
      expect(Object.values(text).every((value: string) => value.length > 0)).toBe(true)
    }
  })

  it('renders an escaped form with a nonce-only style policy', () => {
    const page = loginPage({ text: loginTextFor('fr'), username: '"><x', message: { kind: 'notice', text: '<b>' } }, 200)
    expect(page.body).toContain('value="&#34;&#62;&#60;x"')
    expect(page.body).toContain('<p class="notice" role="status">&#60;b&#62;</p>')
    const nonce = /style nonce="([^"]+)"/u.exec(page.body)?.[1]
    expect(page.headers['content-security-policy']).toBe(`default-src 'none'; style-src 'nonce-${String(nonce)}'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`)
    expect(page.headers['referrer-policy']).toBe('same-origin')
    expect(loginPage({ text: loginTextFor('en') }, 200).body).not.toContain('role=')
  })
})
