/** Only the built-helper checks require screen-recording permission. */
import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'

const path = relative => fileURLToPath(new URL(relative, import.meta.url))

async function until(condition, description) {
  const deadline = performance.now() + 8000
  while (!condition()) {
    assert.ok(performance.now() < deadline, description)
    await sleep(10)
  }
}

function launch(executable, onMessage, args = [], onDiagnostic) {
  const child = spawn(executable, args, { stdio: ['pipe', 'pipe', onDiagnostic ? 'pipe' : 'inherit'] })
  const exited = once(child, 'exit')
  createInterface({ input: child.stdout }).on('line', line => onMessage(JSON.parse(line)))
  if (onDiagnostic) createInterface({ input: child.stderr }).on('line', onDiagnostic)
  return { child, async stop() { if (child.exitCode === null) child.kill(); await exited } }
}

test('a live ancestor in either hierarchy hides a window even if that ancestor is itself hidden', {
  skip: process.platform !== 'darwin',
}, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-cast-parents-'))
  try {
    const fixture = join(dir, 'parents')
    execFileSync('swiftc', ['-O', path('../macos/PresentationWindow.swift'), path('../macos/Protocol.swift'),
      path('window-parents.swift'), '-o', fixture], { cwd: dir, stdio: 'inherit' })
    const result = JSON.parse(execFileSync(fixture, { cwd: dir, encoding: 'utf8', timeout: 30000 }))
    assert.deepEqual(result.selections, [[0], [1], [0], [1, 2], [0], [0], [1], [0, 4]])
    assert.deepEqual(result.serverThenAX, [0, 0, 0])
    assert.deepEqual(result.axThenServer, [4, 4, 4])
    assert.deepEqual(result.opposite, [])
    assert.deepEqual(result.independent, [4])
    assert.deepEqual(result.afterRemoval, [0])
    assert.deepEqual(result.axOnly, [1])
    assert.deepEqual(result.includeChildren, [true, false, false, false, true])
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('the window-sharing indicator presents the window it marks and a window too small for a preview opens none', {
  skip: process.platform !== 'darwin',
}, async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-cast-resolve-'))
  const fixture = join(dir, 'source')
  let source, helper
  try {
    execFileSync('swiftc', ['-O', path('window-source.swift'), '-o', fixture], { cwd: dir, stdio: 'inherit' })
    let identity, tiny, indicator, nested
    source = launch(fixture, message => {
      if (message.tiny) tiny = message.tiny
      else if (message.indicator) indicator = message.indicator
      else if (message.nested) nested = message.nested
      else identity = message
    })
    await until(() => identity, 'test window opened')
    source.child.stdin.write('s\n')
    await until(() => tiny, 'small window opened')
    source.child.stdin.write('m\n')
    await until(() => indicator, 'sharing indicator opened')
    source.child.stdin.write('n\n')
    await until(() => nested, 'document with a nested button opened')
    const messages = []
    helper = launch(path(`../bin/darwin-${process.arch}/dsh-app-cast-helper`), message => messages.push(message))
    let skipped = false
    const resolve = async (id, windowId, minWindowSize) => {
      helper.child.stdin.write(JSON.stringify({ op: 'resolveWindow', id, windowId, lookupTimeoutMs: 5000,
        axTimeoutMs: 350, minWindowSize }) + '\n')
      await until(() => messages.some(message => message.id === id), `window lookup ${id} answered`)
      const answer = messages.find(message => message.id === id)
      if (answer.error?.code === 'permission-denied') { skipped = true; return undefined }
      assert.equal(answer.ok, true)
      return answer.result.windowId
    }
    const merged = await resolve('indicator', indicator, 80)
    if (skipped) { t.skip('screen recording is not permitted for this process'); return }
    // The system draws the indicator inside the shared window; it presents that window rather than a document of its own.
    assert.equal(merged, identity.windowId)
    assert.equal(await resolve('indicator-smallest', indicator, 10), identity.windowId)
    assert.equal(await resolve('tiny', tiny, 80), null)
    // A window passes the same lookup when the bound is below its size, so size alone decides the answer.
    assert.equal(await resolve('tiny-unbounded', tiny, 10), tiny)
    assert.equal(await resolve('document', identity.windowId, 80), identity.windowId)
    // Only a direct child marks the indicator; a document holding a button of that title deeper presents itself.
    assert.equal(await resolve('nested', nested, 80), nested)
    // The bound applies to the window a preview presents, whichever window the operation accessed.
    assert.equal(await resolve('document-bounded', identity.windowId, 300), null)
    assert.equal(await resolve('indicator-bounded', indicator, 300), null)
    source.child.stdin.write('c\n')
  } finally {
    await Promise.all([source?.stop(), helper?.stop()])
    await rm(dir, { recursive: true, force: true })
  }
})
