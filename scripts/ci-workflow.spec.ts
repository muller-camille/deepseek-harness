import { spawnSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import * as yaml from 'js-yaml'
import { describe, expect, it } from 'vitest'

const root = resolve(import.meta.dirname, '..')
const workflowDirectory = resolve(root, '.github/workflows')
const workflowNames = readdirSync(workflowDirectory).filter(name => /\.ya?ml$/u.test(name)).sort()

describe('fork CI workflows', () => {
  it('keeps exactly the Linux workflows this fork runs', () => {
    expect(workflowNames).toEqual([
      'ci-python.yml',
      'ci.yml',
      'expected-filenames.yml',
      'node-addon-system.yml',
      'portable-linux-release.yml',
      'sandbox.yml',
    ])
  })

  it.each(workflowNames)('%s runs every job on a pinned GitHub-hosted Ubuntu runner', (name) => {
    for (const [jobName, job] of Object.entries(workflowJobs(name))) {
      expect(job['runs-on'], `${name}:${jobName}`).toMatch(/^ubuntu-(?:24\.04|latest)$/u)
    }
  })

  it.each(workflowNames)('%s reads no repository secret or variable', (name) => {
    const text = readFileSync(resolve(workflowDirectory, name), 'utf8')

    expect(text).not.toMatch(/\bsecrets\./u)
    expect(text).not.toMatch(/\bvars\./u)
  })

  it.each(workflowNames)('%s disables telemetry for every job', (name) => {
    expect(loadWorkflow(`.github/workflows/${name}`).env).toMatchObject({ DSH_TELEMETRY_DISABLED: '1' })
  })

  it.each(workflowNames)('%s grants only read access to repository contents at workflow level', (name) => {
    expect(loadWorkflow(`.github/workflows/${name}`).permissions).toEqual({ contents: 'read' })
  })

  it('lists every blocking CI job in the "all checks passed" verdict', () => {
    const jobs = workflowJobs('ci.yml')
    const verdict = jobs['all-checks-passed']
    if (verdict === undefined) throw new TypeError('ci.yml must define all-checks-passed')
    // Coverage shards and the build reach the verdict through the jobs that need them.
    const reached = new Set(jobNeeds(verdict))
    for (const name of jobNeeds(verdict)) {
      const job = jobs[name]
      if (job !== undefined) for (const dependency of jobNeeds(job)) reached.add(dependency)
    }

    expect(verdict.name).toBe('all checks passed')
    expect(verdict.if).toBe("${{ !cancelled() && github.event_name == 'pull_request' }}")
    // The benchmarks run after a merge to master and only report, so they stay out of the pull-request verdict.
    const masterOnly = ['node-24-bench', 'node-24-bench-report']
    expect([...reached].sort()).toEqual(
      Object.keys(jobs).filter(name => name !== 'all-checks-passed' && !masterOnly.includes(name)).sort(),
    )
    // A pull request runs every job the verdict reaches.
    for (const name of reached) expect([undefined, "github.event_name == 'pull_request'"]).toContain(jobs[name]?.if)
  })

  it.each([
    ['node-24-coverage', 'DSH_COVERAGE_SHARD', 'node 24 / coverage ${{ matrix.shard }}/'],
    ['node-24-web-snapshot', 'DSH_WEB_SNAPSHOT_SHARD', 'node 24 / web snapshots ${{ matrix.shard }}/'],
  ])('splits %s into as many shards as its matrix lists', (jobName, variable, title) => {
    const job = workflowJobs('ci.yml')[jobName]
    if (job === undefined || !isRecord(job.strategy) || !isRecord(job.strategy.matrix) || !isRecord(job.env)) {
      throw new TypeError(`ci.yml must define the ${jobName} matrix and environment`)
    }
    const shards = job.strategy.matrix.shard
    if (!Array.isArray(shards)) throw new TypeError(`${jobName} must list its shards`)

    expect(shards).toEqual(Array.from({ length: shards.length }, (_, index) => index + 1))
    expect(job.env[variable]).toBe(`\${{ matrix.shard }}/${String(shards.length)}`)
    expect(job.name).toBe(`${title}${String(shards.length)}`)
  })

  it('runs the benchmarks after a merge to master and every other job on pull requests', () => {
    const triggers = loadWorkflow(resolve(workflowDirectory, 'ci.yml')).on
    expect(triggers).toEqual({ pull_request: null, push: { branches: ['master'] } })
    const jobs = workflowJobs('ci.yml')
    expect(jobs['node-24-build']?.if).toBeUndefined()
    expect(jobs['node-24-bench']?.if).toBe("github.event_name == 'push'")
    expect(jobs['node-24-bench-report']?.if).toBe("${{ !cancelled() && github.event_name == 'push' }}")
  })

  it('tests only the Node 24 release that the portable archive ships', () => {
    const versions = workflowNames.flatMap(name => Object.values(workflowJobs(name)).flatMap(job =>
      (Array.isArray(job.steps) ? job.steps : []).flatMap((step) => {
        const version = isRecord(step) && isRecord(step.with) ? step.with['node-version'] : undefined
        return typeof version === 'string' || typeof version === 'number' ? [String(version)] : []
      })))
    expect(new Set(versions)).toEqual(new Set(['${{ env.PRIMARY_NODE_VERSION }}', '^24.22.3']))
    expect(loadWorkflow(resolve(workflowDirectory, 'ci.yml')).env).toMatchObject({ PRIMARY_NODE_VERSION: '^24.22.3' })
  })

  it.each([
    ['ci-python.yml', 'python/**'],
    ['sandbox.yml', 'packages/sandbox/**'],
    ['portable-linux-release.yml', 'scripts/portable-linux-release/**'],
  ])('runs %s on a pull request only when it changes the files that workflow checks', (name, owned) => {
    const triggers = loadWorkflow(resolve(workflowDirectory, name)).on
    if (!isRecord(triggers) || !isRecord(triggers.pull_request)) throw new TypeError(`${name} must filter its pull_request trigger`)
    const paths = triggers.pull_request.paths
    expect(paths).toEqual(expect.arrayContaining([`.github/workflows/${name}`, owned, 'pnpm-lock.yaml']))
    expect(triggers.push).toMatchObject({ branches: ['master'] })
  })

  it('reports benchmark budget misses as warnings instead of failing the phase jobs', () => {
    const job = workflowJobs('ci.yml')['node-24-bench']
    if (job === undefined || !Array.isArray(job.steps)) throw new TypeError('ci.yml must define node-24-bench steps')
    const steps = job.steps.filter(isRecord)
    const bench = steps.find(step => step.run === 'pnpm run check:ci:bench-prebuilt')

    expect(bench?.['continue-on-error']).toBe(true)
    expect(typeof bench?.id).toBe('string')
    const warning = steps.find(step => step.if === `steps.${String(bench?.id)}.outcome == 'failure'`)
    expect(String(warning?.run)).toMatch(/^echo "::warning /u)
  })

  it('builds, smoke-tests and publishes only the local-only portable Linux archive', () => {
    const workflow = loadWorkflow('.github/workflows/portable-linux-release.yml')
    if (!isRecord(workflow.on)) throw new TypeError('portable-linux-release.yml must define its events')
    const jobs = workflowJobs('portable-linux-release.yml')
    const steps = jobs.build?.steps
    if (!Array.isArray(steps)) throw new TypeError('portable-linux-release.yml must define build steps')
    const runs = steps.map(step => isRecord(step) && typeof step.run === 'string' ? step.run : '')

    expect(Object.keys(workflow.on).sort()).toEqual(['pull_request', 'push', 'workflow_dispatch'])
    expect(workflow.on.push).toEqual({ branches: ['master'], tags: ['portable-linux-v*'] })
    expect(runs.filter(run => run.includes('scripts/smoke-portable-linux-release.ts'))).toHaveLength(1)
    expect(runs.find(run => run.includes('scripts/smoke-portable-linux-release.ts'))).toContain('-linux-x64-local.tar.gz')
    // This fork ships no standard archive: every package build passes --local-only, and nothing names one.
    const builds = runs.flatMap(run => run.split('\n')).filter(line => line.includes('scripts/build-portable-linux-release.ts'))
    expect(builds).toHaveLength(1)
    expect(builds[0]).toContain('--local-only')
    const publishRuns = (Array.isArray(jobs.publish?.steps) ? jobs.publish.steps : [])
      .map(step => isRecord(step) && typeof step.run === 'string' ? step.run : '').join('\n')
    expect(publishRuns).toContain('-linux-x64-local.tar.gz')
    expect(`${runs.join('\n')}\n${publishRuns}`).not.toMatch(/linux-x64\.tar\.gz/u)
    // The release notes name no upstream vendor either.
    expect(publishRuns).not.toMatch(/deepseek/iu)
    expect(jobs.build?.permissions).toBeUndefined()
    expect(jobs.publish?.if).toBe("github.event_name == 'push' || inputs.publish")
    expect(jobs.publish?.permissions).toEqual({ contents: 'write' })
  })

  it.each([
    ['a master push', { GITHUB_EVENT_NAME: 'push', GITHUB_REF: 'refs/heads/master', GITHUB_REF_NAME: 'master', GITHUB_REF_TYPE: 'branch', PUBLISH: 'true' }, 'portable-linux-v1.2.3-alpha.4-0123456'],
    ['the version tag', { GITHUB_EVENT_NAME: 'push', GITHUB_REF: 'refs/tags/portable-linux-v1.2.3-alpha.4', GITHUB_REF_NAME: 'portable-linux-v1.2.3-alpha.4', GITHUB_REF_TYPE: 'tag', PUBLISH: 'true' }, 'portable-linux-v1.2.3-alpha.4'],
    ['a pull request', { GITHUB_EVENT_NAME: 'pull_request', GITHUB_REF: 'refs/pull/7/merge', GITHUB_REF_NAME: '7/merge', GITHUB_REF_TYPE: 'branch', PUBLISH: 'false' }, ''],
    ['an unpublished dispatch from another branch', { GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_REF: 'refs/heads/topic', GITHUB_REF_NAME: 'topic', GITHUB_REF_TYPE: 'branch', PUBLISH: 'false' }, ''],
  ])('resolves the release tag of %s', (_name, env, releaseTag) => {
    const result = runVersionStep(env)

    expect(result.status, result.log).toBe(0)
    expect(result.outputs).toEqual({ version: '1.2.3-alpha.4', 'release-tag': releaseTag })
  })

  it.each([
    ['a tag for another version', { GITHUB_EVENT_NAME: 'push', GITHUB_REF: 'refs/tags/portable-linux-v1.2.2', GITHUB_REF_NAME: 'portable-linux-v1.2.2', GITHUB_REF_TYPE: 'tag', PUBLISH: 'true' }],
    ['a published dispatch from another branch', { GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_REF: 'refs/heads/topic', GITHUB_REF_NAME: 'topic', GITHUB_REF_TYPE: 'branch', PUBLISH: 'true' }],
  ])('refuses to publish from %s', (_name, env) => {
    const result = runVersionStep(env)

    expect(result.status).toBe(1)
    expect(result.log).toContain('Publication requires master or the portable-linux-v1.2.3-alpha.4 tag')
  })
})

/** Run the portable release workflow's version step in a scratch checkout of version 1.2.3-alpha.4. */
function runVersionStep(env: Record<string, string>): { status: number | null; log: string; outputs: Record<string, string> } {
  const steps = workflowJobs('portable-linux-release.yml').build?.steps
  if (!Array.isArray(steps)) throw new TypeError('portable-linux-release.yml must define build steps')
  const step: unknown = steps.find(candidate => isRecord(candidate) && candidate.id === 'version')
  if (!isRecord(step) || typeof step.run !== 'string') throw new TypeError('portable-linux-release.yml must define the version step')
  const checkout = mkdtempSync(join(tmpdir(), 'dsh-portable-version-'))
  try {
    writeFileSync(join(checkout, 'package.json'), JSON.stringify({ version: '1.2.3-alpha.4' }))
    const output = join(checkout, 'github-output')
    writeFileSync(output, '')
    const result = spawnSync('bash', ['-e', '-c', step.run], {
      cwd: checkout,
      encoding: 'utf8',
      env: { PATH: process.env.PATH, GITHUB_OUTPUT: output, GITHUB_SHA: '0123456789abcdef0123456789abcdef01234567', ...env },
    })
    const outputs = Object.fromEntries(readFileSync(output, 'utf8').split('\n').filter(line => line !== '').map((line) => {
      const separator = line.indexOf('=')
      return [line.slice(0, separator), line.slice(separator + 1)]
    }))
    return { status: result.status, log: result.stdout + result.stderr, outputs }
  } finally {
    rmSync(checkout, { recursive: true, force: true })
  }
}

describe('bubblewrap preparation script', () => {
  it('pins bubblewrap to a recorded Launchpad build and excludes Ubuntu pool downloads', () => {
    const script = readFileSync(resolve(root, 'scripts/prepare-ci-bubblewrap.sh'), 'utf8')
    const url = /^readonly BUBBLEWRAP_URL="([^"]+)"$/mu.exec(script)?.[1]

    expect(url).toMatch(
      /^https:\/\/launchpad\.net\/ubuntu\/\+source\/bubblewrap\/[^/]+\/\+build\/\d+\/\+files\/bubblewrap_[^/]+_amd64\.deb$/u,
    )
    // Ubuntu removes superseded versions from its live package pool.
    expect(script).not.toMatch(/https?:\/\/[^/'"\s]+\/ubuntu(?:-ports)?\/pool\//u)
  })

  it('verifies the archive against the pinned digest', () => {
    const script = readFileSync(resolve(root, 'scripts/prepare-ci-bubblewrap.sh'), 'utf8')

    expect(script).toMatch(/^readonly BUBBLEWRAP_SHA256='[0-9a-f]{64}'$/mu)
    expect(script).toContain('acquire_verified_archive "$BUBBLEWRAP_URL" "$BUBBLEWRAP_SHA256" "$archive"')
  })

  it('restores the verified archive before each CI preparation and saves it only on a cache miss', () => {
    const script = readFileSync(resolve(root, 'scripts/prepare-ci-bubblewrap.sh'), 'utf8')
    expect(script).toContain('readonly BUBBLEWRAP_CACHE_DIR="${HOME}/.cache/dsh-ci/bubblewrap"')
    const cache = {
      path: '~/.cache/dsh-ci/bubblewrap',
      key: "bubblewrap-${{ runner.os }}-${{ runner.arch }}-${{ hashFiles('scripts/prepare-ci-bubblewrap.sh') }}",
    }

    let preparations = 0
    for (const [jobName, job] of Object.entries(workflowJobs('ci.yml'))) {
      const steps = Array.isArray(job.steps) ? job.steps.filter(isRecord) : []
      const preparation = steps.findIndex(step =>
        typeof step.run === 'string' && step.run.includes('bash scripts/prepare-ci-bubblewrap.sh'))
      if (preparation < 0) continue
      preparations += 1
      expect(steps[preparation - 1], jobName).toEqual({
        name: 'Restore verified bubblewrap archive',
        id: 'bubblewrap-cache',
        uses: 'actions/cache/restore@v6.1.0',
        with: cache,
      })
      expect(steps[preparation + 1], jobName).toEqual({
        name: 'Save verified bubblewrap archive',
        if: "steps.bubblewrap-cache.outputs.cache-hit != 'true'",
        uses: 'actions/cache/save@v6.1.0',
        with: cache,
      })
    }
    expect(preparations).toBeGreaterThan(0)
  })
})

describe('Git hooks', () => {
  it('leaves frozen Agent Note artifacts to the archive verifier', () => {
    const lefthook = loadWorkflow('lefthook.yml')

    for (const hookName of ['pre-commit', 'pre-merge-commit']) {
      const hook = lefthook[hookName]
      if (!isRecord(hook) || !Array.isArray(hook.jobs)) {
        throw new TypeError(`lefthook must define ${hookName} jobs`)
      }
      expect(hook.jobs).toContainEqual({
        name: 'archived agent notes',
        glob: '.agents/notes/archived/**',
        run: 'node_modules/.bin/tsx scripts/verify-archived-agent-notes.ts',
      })
    }
  })

  it('repeats the pre-commit whitespace check in CI over the pull request range, with the history that range needs', () => {
    const preCommit = loadWorkflow('lefthook.yml')['pre-commit']
    if (!isRecord(preCommit) || !Array.isArray(preCommit.jobs)) throw new TypeError('lefthook must define pre-commit jobs')
    expect(preCommit.jobs).toContainEqual({ name: 'whitespace (staged)', run: 'git diff --cached --check' })

    const steps = workflowJobs('ci.yml')['node-24']?.steps
    if (!Array.isArray(steps)) throw new TypeError('node-24 must define steps')
    const names = steps.map((step: unknown) => isRecord(step) ? step.name ?? step.uses : undefined)
    const whitespace = names.indexOf('Check whitespace in the pull request\'s changes')
    expect(steps[whitespace]).toEqual({
      name: 'Check whitespace in the pull request\'s changes',
      env: {
        BASE_SHA: '${{ github.event.pull_request.base.sha }}',
        HEAD_SHA: '${{ github.event.pull_request.head.sha }}',
      },
      run: 'git diff --check "$BASE_SHA...$HEAD_SHA"',
    })
    // The merge base can be any number of commits behind either tip, and the check needs no installed dependency.
    expect(names[whitespace - 1]).toMatch(/^actions\/checkout@/)
    expect(steps[whitespace - 1]).toMatchObject({ with: { 'fetch-depth': 0 } })
    expect(whitespace).toBeLessThan(names.indexOf('Install (immutable)'))
  })
})

function loadWorkflow(path: string): Record<string, unknown> {
  const workflow: unknown = yaml.load(readFileSync(resolve(root, path), 'utf8'))
  if (!isRecord(workflow)) throw new TypeError(`${path} must define a workflow`)
  return workflow
}

function workflowJobs(name: string): Record<string, Record<string, unknown>> {
  const workflow = loadWorkflow(`.github/workflows/${name}`)
  if (!isRecord(workflow.jobs)) throw new TypeError(`${name} must define jobs`)
  const jobs: Record<string, Record<string, unknown>> = {}
  for (const [jobName, job] of Object.entries(workflow.jobs)) {
    if (!isRecord(job)) throw new TypeError(`${name}:${jobName} must be a job`)
    jobs[jobName] = job
  }
  return jobs
}

function jobNeeds(job: Record<string, unknown>): string[] {
  const needs = job.needs
  if (typeof needs === 'string') return [needs]
  return Array.isArray(needs) ? needs.filter(need => typeof need === 'string') : []
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
