import { execFileSync } from 'node:child_process'
import { mkdir, realpath, rename, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { decodeSegments, isMarkdown, listDirectory, openFile, resolveFile, resolveInFolder } from '../src/files.ts'
import { temporaryDirectory } from './harness.ts'

const posix = process.platform !== 'win32'

async function site() {
  const root = await realpath(await temporaryDirectory('dsh-share-files-'))
  const shared = join(root, 'site')
  await mkdir(join(shared, 'docs', 'deep'), { recursive: true })
  await mkdir(join(shared, '.git'))
  await writeFile(join(shared, 'index.html'), '<h1>site</h1>')
  await writeFile(join(shared, 'docs', 'deep', 'note.md'), '# note')
  await writeFile(join(shared, '.env'), 'SECRET=1')
  await writeFile(join(shared, '.git', 'config'), '[core]')
  await writeFile(join(root, 'outside.txt'), 'outside')
  return { root, shared }
}

async function text(stream: ReadableStream<Uint8Array>): Promise<string> {
  return new Response(stream).text()
}

describe('request segments', () => {
  it('decodes once and refuses hidden, separator, and malformed segments', () => {
    expect(decodeSegments('')).toEqual([])
    expect(decodeSegments('docs//deep/')).toEqual(['docs', 'deep'])
    expect(decodeSegments('a%20b/%E4%BD%A0')).toEqual(['a b', '你'])
    for (const rest of ['..', '%2e%2e', '.env', 'docs/.git', 'a%2Fb', 'a%5Cb', 'a%00', '%E4%BD', '%2e']) {
      expect(decodeSegments(rest)).toBeUndefined()
    }
  })

  it('rethrows a decoder failure other than URIError', () => {
    const original = globalThis.decodeURIComponent
    globalThis.decodeURIComponent = () => { throw new RangeError('broken decoder') }
    try {
      expect(() => decodeSegments('a')).toThrow('broken decoder')
    } finally {
      globalThis.decodeURIComponent = original
    }
  })
})

describe('folder confinement', () => {
  it('resolves visible files and folders inside the share', async () => {
    const { shared } = await site()
    expect(await resolveInFolder(shared, [])).toEqual({ kind: 'directory', path: shared })
    expect(await resolveInFolder(shared, ['docs', 'deep', 'note.md'])).toEqual({ kind: 'file', path: join(shared, 'docs', 'deep', 'note.md') })
    expect(await resolveInFolder(shared, ['missing.txt'])).toBeUndefined()
    expect(await resolveInFolder(shared, ['index.html', 'child'])).toBeUndefined()
  })

  it.skipIf(!posix)('refuses links that leave the share or reach hidden entries, and a replaced root', async () => {
    const { root, shared } = await site()
    await symlink(join(root, 'outside.txt'), join(shared, 'escape.txt'))
    await symlink(root, join(shared, 'parent'))
    await symlink(join(shared, '.git'), join(shared, 'git'))
    await symlink(join(shared, 'docs'), join(shared, 'alias'))
    await symlink(join(root, 'site-other'), join(shared, 'dangling'))
    await writeFile(join(root, 'site-other-file'), 'x')
    expect(await resolveInFolder(shared, ['escape.txt'])).toBeUndefined()
    expect(await resolveInFolder(shared, ['parent', 'outside.txt'])).toBeUndefined()
    expect(await resolveInFolder(shared, ['git', 'config'])).toBeUndefined()
    expect(await resolveInFolder(shared, ['dangling'])).toBeUndefined()
    expect(await resolveInFolder(shared, ['alias', 'deep', 'note.md'])).toEqual({ kind: 'file', path: join(shared, 'docs', 'deep', 'note.md') })
    // A sibling whose name extends the share's name is outside it.
    await symlink(join(root, 'site-other-file'), join(shared, 'sibling'))
    expect(await resolveInFolder(shared, ['sibling'])).toBeUndefined()

    execFileSync('mkfifo', [join(shared, 'pipe')])
    expect(await resolveInFolder(shared, ['pipe'])).toBeUndefined()

    await rename(shared, join(root, 'moved'))
    await symlink(root, shared)
    expect(await resolveInFolder(shared, [])).toBeUndefined()
    expect(await resolveFile(join(shared, 'outside.txt'))).toBeUndefined()
  })

  it('serves the filesystem root share by its own separator', async () => {
    const { shared } = await site()
    const root = await realpath('/')
    expect((await resolveInFolder(root, []))?.kind).toBe('directory')
    const segments = shared.split(/[\\/]/u).filter(part => part !== '' && !part.endsWith(':'))
    expect(await resolveInFolder(root, [...segments, 'index.html'])).toEqual({ kind: 'file', path: join(shared, 'index.html') })
  })

  it('rethrows unexpected filesystem errors', async () => {
    const { shared } = await site()
    const long = 'x'.repeat(5000)
    await expect(resolveInFolder(shared, [long])).rejects.toMatchObject({ code: 'ENAMETOOLONG' })
    await expect(resolveFile(join(shared, long))).rejects.toMatchObject({ code: 'ENAMETOOLONG' })
  })
})

describe('shared files', () => {
  it('resolves a regular file only while it keeps its real path', async () => {
    const { shared } = await site()
    const file = join(shared, 'index.html')
    expect(await resolveFile(file)).toEqual({ kind: 'file', path: file })
    expect(await resolveFile(join(shared, 'docs'))).toBeUndefined()
    expect(await resolveFile(join(shared, 'gone.txt'))).toBeUndefined()
  })

  it('opens files with their media type, serving undisplayable text as plain text', async () => {
    const { shared } = await site()
    const html = await openFile(join(shared, 'index.html'))
    expect(html).toMatchObject({ contentType: 'text/html; charset=utf-8', size: 13 })
    expect(await text(html!.body)).toBe('<h1>site</h1>')
    await writeFile(join(shared, 'main.py'), 'print("hi")\n')
    await writeFile(join(shared, 'app.ts'), 'export const x = 1\n')
    await writeFile(join(shared, 'blob.bin'), Buffer.from([0, 1, 2, 3]))
    await writeFile(join(shared, 'bad.go'), Buffer.from([0xff, 0xfe, 0x41]))
    await writeFile(join(shared, 'image.png'), Buffer.from([0x89, 0x50]))
    await writeFile(join(shared, 'empty.dat'), '')
    const long = Buffer.alloc(9000, 'a')
    long.write('é', 8191)
    await writeFile(join(shared, 'cut.log2'), long)
    const types: Record<string, string> = {}
    for (const name of ['main.py', 'app.ts', 'blob.bin', 'bad.go', 'image.png', 'empty.dat', 'cut.log2']) {
      const opened = await openFile(join(shared, name))
      types[name] = opened!.contentType
      await opened!.body.cancel()
    }
    expect(types).toEqual({
      'main.py': 'text/plain; charset=utf-8',
      'app.ts': 'text/plain; charset=utf-8',
      'blob.bin': 'application/octet-stream',
      'bad.go': 'application/octet-stream',
      'image.png': 'image/png',
      'empty.dat': 'text/plain; charset=utf-8',
      'cut.log2': 'text/plain; charset=utf-8',
    })
    expect(await openFile(join(shared, 'gone.txt'))).toBeUndefined()
    expect(await openFile(join(shared, 'docs'))).toBeUndefined()
  })

  it.skipIf(!posix)('refuses a final symbolic link and a FIFO when opening', async () => {
    const { root, shared } = await site()
    await symlink(join(root, 'outside.txt'), join(shared, 'link.txt'))
    expect(await openFile(join(shared, 'link.txt'))).toBeUndefined()
    execFileSync('mkfifo', [join(shared, 'pipe')])
    expect(await openFile(join(shared, 'pipe'))).toBeUndefined()
  })

  it('rethrows unexpected open and read failures', async () => {
    const { shared } = await site()
    await expect(openFile(join(shared, 'x'.repeat(5000)))).rejects.toMatchObject({ code: 'ENAMETOOLONG' })
    const decode = vi.spyOn(TextDecoder.prototype, 'decode').mockImplementation(() => { throw new RangeError('decoder broke') })
    try {
      await writeFile(join(shared, 'main.py'), 'x')
      await expect(openFile(join(shared, 'main.py'))).rejects.toThrow('decoder broke')
    } finally {
      decode.mockRestore()
    }
  })

  it('names Markdown documents', () => {
    expect(['a.md', 'B.MARKDOWN', 'c.mdx', 'md'].map(isMarkdown)).toEqual([true, true, false, false])
  })
})

describe('folder listings', () => {
  it('lists visible files and folders, directories first, within the limit', async () => {
    const { root, shared } = await site()
    await writeFile(join(shared, 'b.txt'), 'bb')
    await writeFile(join(shared, 'a.txt'), 'a')
    if (posix) {
      await symlink(join(root, 'missing'), join(shared, 'dangling'))
      execFileSync('mkfifo', [join(shared, 'pipe')])
    }
    expect(await listDirectory(shared, 10)).toEqual({
      entries: [
        { name: 'docs', directory: true },
        { name: 'a.txt', directory: false, size: 1 },
        { name: 'b.txt', directory: false, size: 2 },
        { name: 'index.html', directory: false, size: 13 },
      ],
      omitted: 0,
    })
    expect(await listDirectory(shared, 2)).toMatchObject({ omitted: 2 })
  })

  it.skipIf(!posix)('rethrows unexpected stat failures', async () => {
    const { shared } = await site()
    await symlink('loop-b', join(shared, 'loop-a'))
    await symlink('loop-a', join(shared, 'loop-b'))
    await expect(listDirectory(shared, 10)).rejects.toMatchObject({ code: 'ELOOP' })
  })
})
