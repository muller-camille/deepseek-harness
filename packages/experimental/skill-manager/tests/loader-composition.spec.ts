/** The skill manager booted by the Loader beside the skill registry and the filesystem skill provider. */
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import Include from '@deepseek-ai/cordis-plugin-include'
import * as fsPlugin from '@deepseek-ai/dsh-fs-local'
import * as sessionPlugin from '@deepseek-ai/dsh-session-store'
import * as sessionDataPlugin from '@deepseek-ai/dsh-session-data-persisted'
import * as sessionProjectionPlugin from '@deepseek-ai/dsh-session-projection'
import * as skillPlugin from '@deepseek-ai/dsh-skill'
import { isModelInvocable, isUserInvocable } from '@deepseek-ai/dsh-skill'
import * as skillFileSystemPlugin from '@deepseek-ai/dsh-skill-filesystem'
import * as systemPromptPlugin from '@deepseek-ai/dsh-system-prompt'
import * as workingDirectoryPlugin from '@deepseek-ai/dsh-working-directory'
import * as skillManagerPlugin from '../src/index.ts'

let context: Context | undefined
let base: string | undefined

afterEach(async () => {
  await context?.fiber.dispose()
  context = undefined
  vi.unstubAllEnvs()
  if (base !== undefined) await rm(base, { recursive: true, force: true })
  base = undefined
})

describe('skill manager real Loader composition', () => {
  it('saves a skill under $DSH_HOME that the registry lists and loads for people and the model', async () => {
    base = await realpath(await mkdtemp(join(tmpdir(), 'dsh-skill-manager-loader-')))
    const home = join(base, 'dsh')
    const project = join(base, 'project')
    await mkdir(join(project, '.git'), { recursive: true })
    // Both plugins resolve their default user skill root from these variables, so the test never reads the real home.
    vi.stubEnv('DSH_HOME', home)
    vi.stubEnv('DSH_AGENTS_HOME', join(base, 'agents'))
    vi.stubEnv('DSH_BUNDLED_SKILL_DIR', join(base, 'bundled'))
    const fixture = await readFile(new URL('./fixtures/cordis.yml', import.meta.url), 'utf8')
    const configPath = join(base, 'cordis.yml')
    await writeFile(configPath, fixture.replace('{{project}}', project.replaceAll('\\', '/')))
    const ctx = context = new Context()
    ctx.baseUrl = pathToFileURL(base).href + '/'
    await ctx.plugin(Loader)
    ctx.loader.builtins.include = Include
    const modules = new Map<string, unknown>([
      ['@deepseek-ai/dsh-session-store', sessionPlugin],
      ['@deepseek-ai/dsh-system-prompt', systemPromptPlugin],
      ['@deepseek-ai/dsh-fs-local', fsPlugin],
      ['@deepseek-ai/dsh-session-data-persisted', sessionDataPlugin],
      ['@deepseek-ai/dsh-session-projection', sessionProjectionPlugin],
      ['@deepseek-ai/dsh-working-directory', workingDirectoryPlugin],
      ['@deepseek-ai/dsh-skill', skillPlugin],
      ['@deepseek-ai/dsh-skill-filesystem', skillFileSystemPlugin],
      ['@deepseek-ai/dsh-skill-manager', skillManagerPlugin],
    ])
    ctx.loader.internal = {
      version: 'v2',
      async import(specifier: string) {
        if (!modules.has(specifier)) throw new Error('Unexpected Loader import: ' + specifier)
        return modules.get(specifier)
      },
    } as never
    await ctx.loader.create({ name: 'cordis:include', config: { path: pathToFileURL(configPath).href } })
    await ctx.loader.await()

    expect(await ctx.skillManager.listSkills()).toEqual({ root: join(home, 'skills'), complete: true, skills: [] })
    const outcome = await ctx.skillManager.saveSkill({
      name: 'release-notes', description: 'Write release notes', whenToUse: '', body: 'Group the changes by area.',
      userInvocable: true, modelInvocable: true,
    })

    const file = join(home, 'skills', 'release-notes', 'SKILL.md')
    expect(outcome).toMatchObject({ kind: 'listed', skill: { name: 'release-notes', source: 'user-dsh', path: file, editable: true } })
    const [summary] = await ctx.skills.list({ cwd: project })
    expect(summary).toMatchObject({ name: 'release-notes', description: 'Write release notes', path: file })
    const definition = await ctx.skills.get('release-notes', { cwd: project })
    expect(definition?.content).toBe('Group the changes by area.')
    expect(definition !== undefined && isUserInvocable(definition) && isModelInvocable(definition)).toBe(true)

    await ctx.skillManager.removeSkill('release-notes')
    expect(await ctx.skills.get('release-notes', { cwd: project })).toBeUndefined()
  })
})
