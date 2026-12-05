// @vitest-environment jsdom
/** The browser plugin contributes the Skills page and its sidebar entry, and withdraws both with its fiber. */
import { Context } from '@deepseek-ai/cordis'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { SlotRegistry } from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import { resolveSlotLabel } from '@deepseek-ai/dsh-client-ui-slots/client'
import { StaticRemoteAccess, TestRemote } from '@deepseek-ai/dsh-client-test-runtime'
import type { TypertRemoteContribution } from '@deepseek-ai/dsh-typert-protocol'
import { expect, it, onTestFinished, vi } from 'vitest'
import { inject, mountSkillManager, PANEL_ID } from '../src/client/mount.ts'
import type { SkillsFace } from '../src/client/skills-store.ts'
import { SkillsPage } from '../src/client/SkillsPage.tsx'
import { SkillsPanelIcon } from '../src/client/SkillsPanelIcon.tsx'
import type { ManagedSkillList } from '../src/types.ts'

const contribution: TypertRemoteContribution = { package: '@deepseek-ai/dsh-skill-manager', descriptors: [] }

/** The Remote double, accepting the generated `skillManager` contribution as the Client Remote service would. */
class MountingRemote extends TestRemote {
  readonly mounted = vi.fn()
  readonly unmounted = vi.fn(async () => {})

  override $mount(value?: TypertRemoteContribution): Promise<() => Promise<void>> {
    this.mounted(value)
    return Promise.resolve(this.unmounted)
  }
}

/**
 * Compose the slot registry, the locale runtime, static access, and the Remote double, with the `main` and
 * `sidebar.panellist` seats declared.
 * @param allows - the access answer for each action.
 * @returns the composition.
 */
async function bench(allows: (action: string) => boolean = () => true) {
  const ctx = new Context()
  onTestFinished(async () => { await ctx.fiber.dispose() })
  await ctx.plugin(SlotRegistry).await()
  new StaticRemoteAccess(ctx, allows)
  const locale = new LocaleRuntime(ctx)
  ctx.provide('locale', locale)
  const remote = new MountingRemote(ctx, {})
  const slots = ctx.get('slots') as SlotRegistry
  slots.register({
    name: 'root',
    children: {
      'main': { kind: 'keyed', scope: 'root' },
      'sidebar.panellist': { kind: 'list', scope: 'root' },
    },
  } as never, () => null)
  return { ctx, locale, remote, slots }
}

it('adds the page and its sidebar entry once the Remote exists, and withdraws them, the stream, and the dictionaries with its fiber', async () => {
  const { ctx, locale, remote, slots } = await bench()
  const fiber = ctx.plugin({ inject: [...inject], apply: (child: Context) => mountSkillManager(child, contribution) })
  await fiber.await()
  expect(remote.mounted).toHaveBeenCalledWith(contribution)
  expect(slots.entries('main')).toEqual([])
  expect(slots.entries('sidebar.panellist')).toEqual([])

  const steps: string[] = []
  remote.unmounted.mockImplementation(async () => { steps.push('remote unmounted') })
  /** The Host stream: an empty list, then nothing until the client closes it. */
  async function* watch(signal: AbortSignal): AsyncGenerator<ManagedSkillList> {
    steps.push('stream opened')
    const closed: PromiseWithResolvers<void> = Promise.withResolvers()
    signal.addEventListener('abort', () => {
      steps.push('stream closed')
      closed.resolve()
    }, { once: true })
    yield { root: '/home/me/.dsh/skills', complete: true, skills: [] }
    await closed.promise
  }
  remote.provideNamespaces({ skillManager: { watchSkills: watch, readSkill: vi.fn(), saveSkill: vi.fn(), removeSkill: vi.fn() } })
  await vi.waitFor(() => { expect(slots.entries('main')).toHaveLength(1) })

  const [page] = slots.entries('main')
  expect(page).toMatchObject({ locale: 'skillManager', component: SkillsPage })
  expect(page?.options.key).toBe(PANEL_ID)
  const [entry] = slots.entries('sidebar.panellist')
  expect(entry).toMatchObject({ locale: 'skillManager', component: SkillsPanelIcon })
  expect(entry?.options.id).toBe(PANEL_ID)
  expect(resolveSlotLabel(entry?.options.label)).toBe('Skills')

  const injected: object = page!.inject!()
  const face = injected as SkillsFace
  face.ensure()
  await vi.waitFor(() => { expect(face.hooks.skills.getSnapshot().status).toBe('ready') })
  expect(steps).toEqual(['stream opened'])

  await fiber.dispose()
  expect(slots.entries('main')).toEqual([])
  expect(slots.entries('sidebar.panellist')).toEqual([])
  expect(steps).toEqual(['stream opened', 'stream closed', 'remote unmounted'])
  expect(locale.bind('skillManager')('panel')).toBe('panel')
})

it('contributes nothing while the Peer may not list skills', async () => {
  const { ctx, remote, slots } = await bench(action => action !== 'skillManager/listSkills')
  remote.provideNamespaces({ skillManager: { watchSkills: vi.fn(), readSkill: vi.fn(), saveSkill: vi.fn(), removeSkill: vi.fn() } })
  await ctx.plugin({ inject: [...inject], apply: (child: Context) => mountSkillManager(child, contribution) }).await()
  expect(slots.entries('main')).toEqual([])
  expect(slots.entries('sidebar.panellist')).toEqual([])
})

it('loads the browser entry through its generated Remote contribution', async () => {
  vi.doMock('@deepseek-ai/dsh-skill-manager/remote', () => ({ default: contribution }))
  onTestFinished(() => { vi.doUnmock('@deepseek-ai/dsh-skill-manager/remote') })
  const browser = await import('../src/client/index.ts')
  expect(browser.inject).toEqual(inject)
  const { ctx, remote } = await bench()
  const fiber = ctx.plugin({ inject: [...browser.inject], apply: browser.apply })
  await fiber.await()
  expect(remote.mounted).toHaveBeenCalledWith(contribution)
  await fiber.dispose()
  expect(remote.unmounted).toHaveBeenCalledOnce()
})
