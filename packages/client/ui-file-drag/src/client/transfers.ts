/** Browser file transfers; sources only receive prepared operations. */
import { FILE_DRAG_TOKEN_TYPE, resolveDragFileName } from '@deepseek-ai/dsh-util-file-drag'
import { randomUUID } from '@deepseek-ai/dsh-util-crypto'
import type { FileDragSource, PreparedFileDrag } from '@deepseek-ai/dsh-client-ui-primitives/client'

/** Application-local browser transfer owner, including detached source-node drag end. */
export class FileTransfers {
  private active: { token: string; file: File; end: () => void } | undefined
  private readonly prepared = new Set<() => void>()
  private disposed = false
  private readonly lifetime = new AbortController()


  /**
   * Resolve this instance's active transfer.
   * @param transfer - browser drop data.
   * @returns retained bytes only for this instance's current token.
   */
  read(transfer: DataTransfer): File | undefined {
    return this.active?.token === transfer.getData(FILE_DRAG_TOKEN_TYPE) ? this.active.file : undefined
  }

  private assertOpen(signal: AbortSignal): void {
    signal.throwIfAborted()
  }

  /**
   * Prepare the source bytes as a browser file transfer.
   * @param source - content plus export naming.
   * @param signal - caller cancellation.
   * @returns synchronous drag startup and preparation release.
   */
  async prepare(source: FileDragSource, signal: AbortSignal): Promise<PreparedFileDrag> {
    signal = AbortSignal.any([signal, this.lifetime.signal])
    this.assertOpen(signal)
    const file = await this.readSource(source, signal)
    this.assertOpen(signal)
    return this.browser(file)
  }

  private async readSource(source: FileDragSource, signal: AbortSignal): Promise<File> {
    this.assertOpen(signal)
    let content: Blob
    if (source.kind === 'url') {
      const response = await fetch(source.url, { signal, referrerPolicy: 'no-referrer' })
      if (!response.ok) throw new Error('File read failed')
      content = await response.blob()
    } else content = source.blob
    this.assertOpen(signal)
    const mediaType = source.mediaType || content.type
    return new File([content], resolveDragFileName({ ...source, mediaType }), { type: mediaType })
  }

  private browser(file: File): PreparedFileDrag {
    const url = URL.createObjectURL(file)
    let released = false
    let started = false
    const releaseUrl = (): void => { this.prepared.delete(release); URL.revokeObjectURL(url) }
    const release = (): void => { released = true; if (!started) releaseUrl() }
    this.prepared.add(release)
    return {
      start: (transfer, source) => {
        if (released || this.disposed) return false
        this.active?.end()
        started = true
        const token = randomUUID()
        let ended = false
        const end = (): void => {
          if (ended) return
          ended = true
          source.removeEventListener('dragend', end)
          window.removeEventListener('drop', dropped)
          this.active = undefined
          started = false
          if (released) releaseUrl()
        }
        const dropped = (): void => { queueMicrotask(end) }
        this.active = { token, file, end }
        source.addEventListener('dragend', end, { once: true })
        window.addEventListener('drop', dropped, { once: true })
        transfer.items.clear()
        transfer.effectAllowed = 'copy'
        transfer.setData(FILE_DRAG_TOKEN_TYPE, token)
        transfer.setData('DownloadURL', `${file.type || 'application/octet-stream'}:${file.name}:${url}`)
        return true
      },
      release,
    }
  }

  /** End active transfers and retire every preparation, including sources detached during dragging. */
  dispose(): void {
    this.disposed = true
    this.lifetime.abort(new Error('File transfers disposed'))
    this.active?.end()
    for (const release of this.prepared) release()
  }
}
