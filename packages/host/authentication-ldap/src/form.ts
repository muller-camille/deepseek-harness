/** Bounded reading of a sign-in form submission. */

import type { IncomingMessage } from 'node:http'

/** Largest accepted form body; a sign-in form holds two short fields. */
export const MAX_FORM_BYTES = 8192

/** Submitted fields, or why the body was refused. */
export type FormBody =
  | { readonly kind: 'fields'; readonly fields: URLSearchParams }
  | { readonly kind: 'too-large' }
  | { readonly kind: 'unsupported' }

/**
 * Read an `application/x-www-form-urlencoded` body of at most {@link MAX_FORM_BYTES} bytes.
 * @param request - the incoming POST request.
 * @returns the parsed fields, or the refusal.
 */
export async function readForm(request: IncomingMessage): Promise<FormBody> {
  const type = (request.headers['content-type'] ?? '').split(';')[0]?.trim().toLowerCase()
  if (type !== 'application/x-www-form-urlencoded') {
    request.resume()
    return { kind: 'unsupported' }
  }
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let length = 0
    // An oversized body is drained rather than destroyed, so the connection can still carry the refusal.
    request.on('data', (chunk: Buffer) => {
      length += chunk.byteLength
      if (length <= MAX_FORM_BYTES) chunks.push(chunk)
    })
    request.once('error', reject)
    request.once('end', () => {
      resolve(length > MAX_FORM_BYTES
        ? { kind: 'too-large' }
        : { kind: 'fields', fields: new URLSearchParams(Buffer.concat(chunks).toString('utf8')) })
    })
  })
}
