// @vitest-environment jsdom
import { Context } from '@deepseek-ai/cordis'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import { SlotRegistry } from '@deepseek-ai/dsh-client-ui-renderer/client'
import { apply, inject } from '../src/client/index.ts'
import { HarnessBrandMark, HarnessBrandName, HarnessMonogram, NoHeroMark } from '../src/client/Brand.tsx'
import { de, en, es, fr, ja, NS, pt, ru, zh } from '../src/client/locales.ts'
import { apply as hostApply } from '../src/index.ts'

afterEach(() => {
  cleanup()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

const SIDEBAR_HOLES = ['sidebar.brand.mark', 'sidebar.brand.name'] as const

const HERO_HOLE = 'conversation.hero.brand.mark'

async function bench(declare = true) {
  const ctx = new Context()
  await ctx.plugin(SlotRegistry).await()
  const unregister = vi.fn()
  const register = vi.fn(() => unregister)
  ctx.provide('locale', { register } as never)
  const slots = ctx.get('slots') as SlotRegistry
  const declareHoles = () => slots.register({
    name: 'root',
    children: Object.fromEntries([...SIDEBAR_HOLES, HERO_HOLE].map(name => [name, { kind: 'single', scope: 'root' }])),
  } as never, () => null)
  const disposeHoles = declare ? declareHoles() : undefined
  return { ctx, slots, register, unregister, declareHoles, disposeHoles }
}

describe('Harness browser-brand plugin', () => {
  it('keeps the host Loader entry inert', () => {
    expect(hostApply).not.toThrow()
  })

  it('declares the slot and locale registries', () => {
    expect(inject).toEqual(['slots', 'locale'])
  })

  it('registers the brand copy for every shipped locale and releases it on teardown', async () => {
    const subject = await bench()
    const fiber = subject.ctx.plugin({ inject: [...inject], apply })
    await fiber.await()
    expect(subject.register).toHaveBeenCalledExactlyOnceWith(NS, { zh, en, ja, es, fr, de, ru, pt })
    for (const dictionary of [zh, en, ja, es, fr, de, ru, pt]) expect(dictionary['brand.name']).toBe('Harness')
    await fiber.dispose()
    expect(subject.unregister).toHaveBeenCalledOnce()
  })

  it('keeps local sidebar branding and still leaves the blank home without a mark', async () => {
    vi.stubEnv('DSH_CLIENT_BUILD_PROFILE', 'local')
    const subject = await bench()
    await subject.ctx.plugin({ inject: [...inject], apply }).await()
    for (const hole of SIDEBAR_HOLES) expect(subject.slots.entries(hole)).toHaveLength(0)
    expect(subject.slots.entries(HERO_HOLE)).toHaveLength(1)
  })

  it('fills declarations before or after apply and removes every occupant on teardown', async () => {
    vi.stubEnv('DSH_CLIENT_BUILD_PROFILE', 'official')
    const holes = [...SIDEBAR_HOLES, HERO_HOLE] as const
    const before = await bench()
    const fiber = before.ctx.plugin({ inject: [...inject], apply })
    await fiber.await()
    for (const hole of holes) expect(before.slots.entries(hole)).toHaveLength(1)
    expect(before.slots.entries('sidebar.brand.name')[0]?.locale).toBe(NS)

    before.disposeHoles?.()
    for (const hole of holes) expect(before.slots.entries(hole)).toHaveLength(0)
    before.declareHoles()
    await Promise.resolve()
    for (const hole of holes) expect(before.slots.entries(hole)).toHaveLength(1)

    await fiber.dispose()
    for (const hole of holes) expect(before.slots.entries(hole)).toHaveLength(0)

    const after = await bench(false)
    await after.ctx.plugin({ inject: [...inject], apply }).await()
    for (const hole of holes) expect(after.slots.entries(hole)).toHaveLength(0)
    after.declareHoles()
    await Promise.resolve()
    for (const hole of holes) expect(after.slots.entries(hole)).toHaveLength(1)
  })

  it('draws the H monogram only in the collapsed rail and names the product beside nothing', () => {
    const rail = render(<HarnessBrandMark size={24} placement="rail" />)
    const svg = rail.container.querySelector('svg')
    expect(svg?.getAttribute('width')).toBe('24')
    expect(svg?.getAttribute('aria-hidden')).toBe('true')
    rail.rerender(<HarnessBrandMark size={24} placement="identity" />)
    expect(rail.container.innerHTML).toBe('')

    const name = render(<HarnessBrandName t={key => en[key]} />)
    expect(name.container.textContent).toBe('Harness')
    expect(name.container.querySelector('svg')).toBeNull()
  })

  it('sizes the monogram by its request and draws no hero mark', () => {
    const mark = render(<HarnessMonogram size={34} />)
    expect(mark.container.querySelector('svg')?.getAttribute('height')).toBe('34')
    const hero = render(<NoHeroMark size={34} />)
    expect(hero.container.innerHTML).toBe('')
  })
})
