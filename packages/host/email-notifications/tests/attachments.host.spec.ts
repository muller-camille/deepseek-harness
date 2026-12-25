/** Delivered files read through the real workspace file service, within the attachment limit. */
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { createLiveSession } from '@deepseek-ai/dsh-agent-loop-testkit'
import { brandString } from '@deepseek-ai/dsh-brand'
import { SessionId } from '@deepseek-ai/dsh-session'
import { fileName, readDelivered, type DeliveredFileReader } from '../src/attachments.ts'
import { mountSessions, mountWorkspaceFiles, rootContext, temporaryDirectory } from './harness.ts'

const SID = SessionId('session-files')
const live = (): AbortSignal => new AbortController().signal

async function bench(maxFileBytes?: number) {
  const workspace = await temporaryDirectory('dsh-email-files-')
  const ctx = rootContext()
  await mountSessions(ctx)
  await mountWorkspaceFiles(ctx, workspace, maxFileBytes)
  await createLiveSession(ctx, { id: SID, meta: { cwd: workspace } })
  const reader = ctx.get('workspaceFiles')!
  return { workspace, reader }
}

describe('delivered files', () => {
  it('attaches the files that fit in delivery order and reports the others', async () => {
    const b = await bench()
    await writeFile(join(b.workspace, 'report.txt'), 'r'.repeat(60))
    await writeFile(join(b.workspace, 'big.bin'), 'b'.repeat(200))
    await writeFile(join(b.workspace, 'small.csv'), 's'.repeat(30))
    await writeFile(join(b.workspace, 'last.txt'), 'l'.repeat(20))
    await writeFile(join(b.workspace, 'exact.txt'), 'e'.repeat(10))
    await writeFile(join(b.workspace, 'one.txt'), '1')
    await mkdir(join(b.workspace, 'folder'))
    const paths = ['report.txt', join(b.workspace, 'big.bin'), 'missing.txt', 'folder', 'small.csv', 'last.txt', 'exact.txt', 'one.txt']
    const { attachments, outcomes } = await readDelivered(b.reader, SID, paths, 100, live())
    expect(attachments.map(file => [file.filename, Buffer.from(file.content).toString()])).toEqual([
      ['report.txt', 'r'.repeat(60)], ['small.csv', 's'.repeat(30)], ['exact.txt', 'e'.repeat(10)],
    ])
    expect(outcomes).toEqual([
      { kind: 'attached', name: 'report.txt', bytes: 60 },
      { kind: 'too-large', name: 'big.bin', bytes: 200 },
      { kind: 'missing', name: 'missing.txt' },
      { kind: 'missing', name: 'folder' },
      { kind: 'attached', name: 'small.csv', bytes: 30 },
      // Only 10 bytes of the limit are left: a file of exactly that size fits, and then nothing does.
      { kind: 'too-large', name: 'last.txt', bytes: 20 },
      { kind: 'attached', name: 'exact.txt', bytes: 10 },
      { kind: 'too-large', name: 'one.txt', bytes: 1 },
    ])
    expect((await readDelivered(b.reader, SID, ['one.txt'], 1, live())).outcomes).toEqual([{ kind: 'attached', name: 'one.txt', bytes: 1 }])
  })

  it('attaches nothing while the limit is 0, without a service, or for an unknown conversation', async () => {
    const b = await bench()
    await writeFile(join(b.workspace, 'a.txt'), 'a')
    expect(await readDelivered(b.reader, SID, ['a.txt'], 0, live())).toEqual({ attachments: [], outcomes: [{ kind: 'off', name: 'a.txt' }] })
    expect(await readDelivered(undefined, SID, ['dir/a.txt'], 10, live())).toEqual({
      attachments: [], outcomes: [{ kind: 'unavailable', name: 'a.txt' }],
    })
    expect(await readDelivered(b.reader, SessionId('unknown'), ['a.txt'], 10, live())).toEqual({
      attachments: [], outcomes: [{ kind: 'unavailable', name: 'a.txt' }],
    })
    expect(await readDelivered(b.reader, SID, [], 10, live())).toEqual({ attachments: [], outcomes: [] })
  })

  it('reports a file over the service cap, a file that grew after its size was read, and read failures', async () => {
    const b = await bench(16)
    await writeFile(join(b.workspace, 'grown.txt'), 'g'.repeat(8))
    await writeFile(join(b.workspace, 'capped.txt'), 'c'.repeat(32))
    const reader: DeliveredFileReader = {
      scopeOf: (id, signal) => b.reader.scopeOf(id, signal),
      stat: async (scope, path, signal) => {
        const info = await b.reader.stat(scope, path, signal)
        // The size read before the bytes: the file was smaller then.
        return path === 'capped.txt' || path === 'grown.txt' ? { ...info, bytes: 4 } : info
      },
      readBytes: (scope, path, options, signal) => b.reader.readBytes(scope, path, options, signal),
    }
    const { outcomes } = await readDelivered(reader, SID, ['grown.txt', 'capped.txt'], 6, live())
    expect(outcomes).toEqual([
      { kind: 'too-large', name: 'grown.txt', bytes: 8 },
      { kind: 'too-large', name: 'capped.txt', bytes: undefined },
    ])

    const failing: DeliveredFileReader = {
      scopeOf: reader.scopeOf,
      stat: () => Promise.reject(new Error('EIO: input/output error')),
      readBytes: reader.readBytes,
    }
    expect((await readDelivered(failing, SID, ['x.txt'], 10, live())).outcomes).toEqual([
      { kind: 'unreadable', name: 'x.txt', reason: 'EIO: input/output error' },
    ])
    const unsized: DeliveredFileReader = {
      scopeOf: reader.scopeOf,
      stat: async (scope, path, signal) => {
        const { bytes: _bytes, ...info } = await b.reader.stat(scope, path, signal)
        return info
      },
      readBytes: reader.readBytes,
    }
    expect((await readDelivered(unsized, SID, ['grown.txt'], 10, live())).outcomes).toEqual([{ kind: 'attached', name: 'grown.txt', bytes: 8 }])
    const lost: DeliveredFileReader = {
      ...reader,
      // oxlint-disable-next-line typescript/prefer-promise-reject-errors -- a dependency may reject with a plain value.
      scopeOf: () => Promise.reject('the session store is closed'),
    }
    expect((await readDelivered(lost, SID, ['a.txt', 'b.txt'], 10, live())).outcomes).toEqual([
      { kind: 'unreadable', name: 'a.txt', reason: 'the session store is closed' },
      { kind: 'unreadable', name: 'b.txt', reason: 'the session store is closed' },
    ])
    const scopeOf = vi.fn(reader.scopeOf)
    await readDelivered({ ...reader, scopeOf }, brandString<SessionId>('other'), [], 10, live())
    expect(scopeOf).not.toHaveBeenCalled()
  })

  it('names a file by the last segment of its path', () => {
    expect(fileName('/work/out/report.pdf')).toBe('report.pdf')
    expect(fileName('C:\\work\\out\\report.pdf')).toBe('report.pdf')
    expect(fileName('report.pdf')).toBe('report.pdf')
  })
})
