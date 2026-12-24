// @vitest-environment jsdom
import { File as NodeFile, Blob as NodeBlob } from 'node:buffer'
import { webcrypto } from 'node:crypto'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { FILE_DRAG_TOKEN_TYPE } from '@deepseek-ai/dsh-util-file-drag'
import { FileTransfers } from '../src/client/transfers.ts'

const revokeUrl = vi.fn<(url: string) => void>()
beforeEach(() => {
  revokeUrl.mockReset()
  vi.stubGlobal('File', NodeFile)
  vi.stubGlobal('Blob', NodeBlob)
  vi.stubGlobal('crypto', webcrypto)
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:copy'), revokeObjectURL: revokeUrl }))
})
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })
const blobSource = () => ({ kind: 'blob' as const, blob: new Blob(['%PDF-original'], { type: 'application/pdf' }), name: 'report', mediaType: '' })
const signal = () => new AbortController().signal
function transfer(): DataTransfer {
  const data = new Map<string, string>()
  return Object.assign({} as DataTransfer, { items: { clear: vi.fn() }, effectAllowed: 'none',
    setData: (key: string, value: string) => { data.set(key, value) }, getData: (key: string) => data.get(key) ?? '' })
}

it('fetches generic remote bytes and preserves explicit unknown types and extensions', async () => {
  const fetcher = vi.fn<typeof fetch>(async () => new Response('sheet-bytes', { headers: { 'Content-Type': 'application/x-custom' } }))
  vi.stubGlobal('fetch', fetcher)
  const files = new FileTransfers()
  const prepared = await files.prepare({ kind: 'url', url: '/sheet', name: 'sheet.custom', mediaType: '' }, signal())
  const data = transfer()
  const node = document.createElement('div')
  expect(prepared.start(data, node)).toBe(true)
  const file = files.read(data)!
  expect(file.name).toBe('sheet.custom')
  expect(await file.text()).toBe('sheet-bytes')
  expect(data.getData(FILE_DRAG_TOKEN_TYPE)).not.toBe('')
  node.dispatchEvent(new Event('dragend'))
  expect(files.read(data)).toBeUndefined()
  prepared.release()
  files.dispose()
})

it('keeps retained files through the drop task and retires them afterward', async () => {
  const files = new FileTransfers()
  const prepared = await files.prepare(blobSource(), signal())
  const data = transfer()
  prepared.start(data, document.createElement('div'))
  prepared.release()
  window.dispatchEvent(new Event('drop'))
  expect(files.read(data)).toBeDefined()
  await Promise.resolve()
  expect(files.read(data)).toBeUndefined()
  expect(revokeUrl).toHaveBeenCalledOnce()
  expect(prepared.start(data, document.createElement('div'))).toBe(false)
  files.dispose()
})

it('replaces active transfers and disposes mounted preparations', async () => {
  const files = new FileTransfers()
  const first = await files.prepare(blobSource(), signal())
  const second = await files.prepare(blobSource(), signal())
  const a = transfer(), b = transfer()
  first.start(a, document.createElement('div'))
  second.start(b, document.createElement('div'))
  expect(files.read(a)).toBeUndefined()
  expect(files.read(b)).toBeDefined()
  files.dispose()
  expect(files.read(b)).toBeUndefined()
  expect(revokeUrl).toHaveBeenCalledTimes(2)
  await expect(files.prepare(blobSource(), signal())).rejects.toThrow('File transfers disposed')
})

it('rejects unreadable remote files without retaining a preparation', async () => {
  vi.stubGlobal('fetch', vi.fn<typeof fetch>(async () => new Response('', { status: 404 })))
  const files = new FileTransfers()
  await expect(files.prepare({ kind: 'url', url: '/missing', mediaType: '' }, signal())).rejects.toThrow('File read failed')
  files.dispose()
})

it('does not let an older drop microtask clear a newer transfer and supplies a MIME for untyped files', async () => {
  const files = new FileTransfers()
  const first = await files.prepare(blobSource(), signal())
  const second = await files.prepare({ kind: 'blob', blob: new Blob(['raw']), name: 'raw.custom', mediaType: '' }, signal())
  const a = transfer(), b = transfer()
  first.start(a, document.createElement('div'))
  first.release()
  window.dispatchEvent(new Event('drop'))
  second.start(b, document.createElement('div'))
  await Promise.resolve()
  expect(files.read(b)?.name).toBe('raw.custom')
  expect(b.getData('DownloadURL')).toBe('application/octet-stream:raw.custom:blob:copy')
  files.dispose()
})

it('rejects a Web preparation when the plugin is disposed while fetching', async () => {
  const pending = Promise.withResolvers<Response>()
  vi.stubGlobal('fetch', vi.fn<typeof fetch>(() => pending.promise))
  const files = new FileTransfers()
  const preparing = files.prepare({ kind: 'url', url: '/pending', mediaType: 'application/pdf' }, signal())
  const rejected = expect(preparing).rejects.toThrow()
  files.dispose()
  pending.resolve(new Response('pdf'))
  await rejected
})
