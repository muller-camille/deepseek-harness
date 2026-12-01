// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import { bindSnapshotSelector, makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { en } from '../src/client/locales.ts'
import { SignOut, type SignOutProps } from '../src/client/SignOut.tsx'

afterEach(cleanup)

function mount(username: string | null, wide: boolean) {
  const store = createSnapshotStore<string | null>(username)
  const props = { wide, useLdapUser: bindSnapshotSelector(store), t: makeTranslate(en) } as SignOutProps
  return render(<SignOut {...props} />)
}

describe('SignOut', () => {
  it('renders nothing without a directory user', () => {
    expect(mount(null, true).container.innerHTML).toBe('')
  })

  it('posts to the sign-out route from a full row in the wide sidebar', () => {
    const view = mount('alice', true)
    const form = view.container.querySelector('form')
    expect(form?.getAttribute('method')).toBe('post')
    expect(form?.getAttribute('action')).toBe('logout')
    const button = view.getByRole('button', { name: 'Sign out (Signed in as alice)' })
    expect(button.getAttribute('type')).toBe('submit')
    expect(button.textContent).toBe('Sign outalice')
  })

  it('shows only the icon in the rail', () => {
    const view = mount('alice', false)
    expect(view.getByRole('button', { name: 'Sign out (Signed in as alice)' }).textContent).toBe('')
  })
})
