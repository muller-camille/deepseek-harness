/** Original content and browser file actions. */
/** Original content; the URL must identify the original, not a resized preview. */
export interface FileActionSource {
  readonly url: string
  /** Read through the resource owner's authorized carrier when the source is not a browser URL. */
  readonly read?: (signal: AbortSignal) => Promise<Blob>
  readonly name?: string
  readonly mediaType?: string
}
/** UI-independent Client file actions. */
export interface FileActions {
  /**
   * Request a browser download of the original bytes.
   * @param source - original content.
   * @returns after the browser download was requested; the destination is unknown to the page.
   */
  download(source: FileActionSource): Promise<void>
  /**
   * Copy a decoded, pasteable image.
   * @param source - encoded original.
   * @returns after a pasteable image is on the clipboard.
   */
  copyImage(source: FileActionSource): Promise<void>
}
