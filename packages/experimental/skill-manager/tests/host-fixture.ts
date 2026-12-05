/** A Host composition of the skill registry, the filesystem skill provider, and the skill manager over temp folders. */
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context, type Fiber } from '@deepseek-ai/cordis'
import SkillRegistry from '@deepseek-ai/dsh-skill'
import * as SkillFileSystem from '@deepseek-ai/dsh-skill-filesystem'
import SkillManager from '../src/index.ts'

/** The folders and services of one composition. */
export interface HostBench {
  readonly ctx: Context
  readonly manager: SkillManager
  /** The skill manager's plugin fiber. */
  readonly fiber: Fiber
  /** The temp folder that holds every other folder of the bench. */
  readonly base: string
  /** `$DSH_HOME` of the filesystem provider. */
  readonly home: string
  /** The managed root, `<home>/skills`. */
  readonly root: string
  /** The default working directory, a Git project. */
  readonly project: string
  /** The bundled skill folder. */
  readonly bundled: string
}

/** Options of {@link hostBench}. */
export interface HostBenchOptions {
  /** Whether a filesystem skill provider reads the folders; default true. */
  readonly filesystem?: boolean
}

/**
 * Owns the temp folders and Contexts of one spec file; `cleanup` disposes every Context, then removes every folder.
 */
export class HostBenches {
  private readonly folders: string[] = []
  private readonly contexts: Context[] = []

  /**
   * Compose the registry, an optional filesystem provider, a working directory, and the skill manager.
   * @param options - the composition's options.
   * @returns the bench.
   */
  async create(options: HostBenchOptions = {}): Promise<HostBench> {
    const base = await realpath(await mkdtemp(join(tmpdir(), 'dsh-skill-manager-')))
    this.folders.push(base)
    const home = join(base, 'dsh')
    const project = join(base, 'project')
    const bundled = join(base, 'bundled')
    await mkdir(join(project, '.git'), { recursive: true })
    await mkdir(bundled, { recursive: true })
    const ctx = new Context()
    this.contexts.push(ctx)
    await ctx.plugin(SkillRegistry)
    if (options.filesystem ?? true) {
      await ctx.plugin(SkillFileSystem, {
        dshHome: home, agentsHome: join(base, 'agents'), bundledSkillDir: bundled, watch: false,
      })
    }
    ctx.provide('workingDirectory', { defaultDirectory: project } as never)
    // An explicit root keeps every write inside the bench; the default root reads the real `$DSH_HOME`.
    const root = join(home, 'skills')
    const fiber = ctx.plugin(SkillManager, { root })
    await fiber
    return { ctx, manager: ctx.skillManager, fiber, base, home, root, project, bundled }
  }

  /** Dispose every Context, then remove every temp folder. */
  async cleanup(): Promise<void> {
    for (const ctx of this.contexts.splice(0)) await ctx.fiber.dispose()
    for (const folder of this.folders.splice(0)) await rm(folder, { recursive: true, force: true })
  }
}

/**
 * Write a skill file.
 * @param root - the skill root.
 * @param name - the skill's folder name.
 * @param frontmatter - YAML lines between the delimiters.
 * @param body - the text after the frontmatter.
 * @returns the file path.
 */
export async function writeSkill(root: string, name: string, frontmatter: string, body = 'Follow the steps.'): Promise<string> {
  await mkdir(join(root, name), { recursive: true })
  const file = join(root, name, 'SKILL.md')
  await writeFile(file, `---\n${frontmatter}\n---\n\n${body}\n`)
  return file
}
