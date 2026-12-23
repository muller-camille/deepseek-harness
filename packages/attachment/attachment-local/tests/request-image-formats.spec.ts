/** Request images for routes whose server decodes only some image formats. */
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import sharp from 'sharp'
import { afterEach, describe, expect, it } from 'vitest'
import type { ImageMediaType, ImageRequestTarget } from '@deepseek-ai/dsh-attachment'
import { encodedMediaType } from '../src/encoding.ts'
import LocalAttachmentStore from '../src/index.ts'

const homes: string[] = []
const PNG_OR_JPEG: readonly ImageMediaType[] = ['image/png', 'image/jpeg']

async function bench(): Promise<{ attachments: LocalAttachmentStore; dshHome: string }> {
  const dshHome = await mkdtemp(join(tmpdir(), 'dsh-request-image-formats-'))
  homes.push(dshHome)
  return { attachments: new LocalAttachmentStore(new Context(), { dshHome }), dshHome }
}

/** A solid image in one encoding; `alpha` gives it a half-transparent fill. */
async function solid(width: number, height: number, format: 'png' | 'webp', alpha = false): Promise<Uint8Array> {
  const created = sharp({
    create: { width, height, channels: alpha ? 4 : 3, background: { r: 12, g: 34, b: 56, alpha: 0.5 } },
  })
  return new Uint8Array(await (format === 'png' ? created.png() : created.webp({ lossless: true })).toBuffer())
}

function target(width: number, height: number, mediaTypes?: readonly ImageMediaType[]): ImageRequestTarget {
  return { width, height, maxImageBytes: 1024 * 1024, imageTargetBytes: 1024 * 1024, ...mediaTypes === undefined ? {} : { mediaTypes } }
}

afterEach(async () => {
  await Promise.all(homes.splice(0).map(home => rm(home, { recursive: true, force: true })))
})

describe('request images for a route with accepted formats', () => {
  it('sends an in-budget WebP attachment as JPEG to a route that excludes WebP, and unchanged otherwise', async () => {
    const { attachments } = await bench()
    const webp = await attachments.saveImage({ data: await solid(16, 8, 'webp'), mediaType: 'image/webp' })
    const stored = await attachments.readImage(webp)

    const unrestricted = await attachments.readImageRequest(webp, target(16, 8))
    const restricted = await attachments.readImageRequest(webp, target(16, 8, PNG_OR_JPEG))

    expect(unrestricted).toMatchObject({ mediaType: 'image/webp', data: stored.data })
    expect(restricted).toMatchObject({ mediaType: 'image/jpeg', width: 16, height: 8, hasAlpha: false })
    await expect(sharp(restricted.data).metadata()).resolves.toMatchObject({ format: 'jpeg', width: 16, height: 8 })
  })

  it('keeps the alpha of a transparent source as PNG when the route excludes WebP', async () => {
    const { attachments } = await bench()
    const source = await attachments.saveImage({ data: await solid(64, 32, 'png', true), mediaType: 'image/png' })

    const request = await attachments.readImageRequest(source, target(22, 11, PNG_OR_JPEG))

    expect(request).toMatchObject({ mediaType: 'image/png', width: 22, height: 11, hasAlpha: true })
    await expect(sharp(request.data).metadata()).resolves.toMatchObject({ format: 'png', hasAlpha: true, depth: 'uchar' })
  })

  it('encodes an opaque source as WebP when the route excludes JPEG', async () => {
    const { attachments } = await bench()
    const source = await attachments.saveImage({ data: await solid(64, 32, 'png'), mediaType: 'image/png' })

    const request = await attachments.readImageRequest(source, target(22, 11, ['image/png', 'image/webp']))

    expect(request).toMatchObject({ mediaType: 'image/webp', width: 22, height: 11 })
  })

  it('refuses accepted formats that cannot carry a transparent image', async () => {
    const { attachments } = await bench()
    const source = await attachments.saveImage({ data: await solid(8, 4, 'png'), mediaType: 'image/png' })

    await expect(attachments.readImageRequest(source, target(8, 4, ['image/jpeg', 'image/gif'])))
      .rejects.toThrow('Image request mediaTypes must include image/png or image/webp, so a transparent image keeps its alpha.')
  })

  it('keys the cache by the accepted formats, whatever their order or repetition', async () => {
    const { attachments } = await bench()
    const source = await attachments.saveImage({ data: await solid(64, 32, 'png'), mediaType: 'image/png' })

    const [open, restricted, reordered] = await Promise.all([
      undefined,
      PNG_OR_JPEG,
      ['image/jpeg', 'image/png', 'image/jpeg'] as const,
    ].map(mediaTypes => attachments.readImageRequest(source, target(22, 11, mediaTypes))))

    expect(restricted?.variantId).not.toBe(open?.variantId)
    expect(reordered?.variantId).toBe(restricted?.variantId)
  })

  it('regenerates a cached variant whose format the route does not accept', async () => {
    const { attachments, dshHome } = await bench()
    const source = await attachments.saveImage({ data: await solid(64, 32, 'png'), mediaType: 'image/png' })
    const initial = await attachments.readImageRequest(source, target(22, 11, PNG_OR_JPEG))
    const hash = String(initial.variantId).slice('sha256:'.length)
    await writeFile(join(dshHome, 'cache', 'attachments', 'request-images', hash.slice(0, 2), hash), await solid(22, 11, 'webp'))

    const regenerated = await attachments.readImageRequest(source, target(22, 11, PNG_OR_JPEG))

    expect(regenerated).toMatchObject({ mediaType: 'image/jpeg', data: initial.data })
  })
})

describe('encoder choice', () => {
  it.each([
    [false, undefined, 'image/jpeg'],
    [true, undefined, 'image/webp'],
    [false, ['image/png', 'image/webp'], 'image/webp'],
    [true, ['image/png', 'image/jpeg'], 'image/png'],
    [false, ['image/png'], 'image/png'],
  ] as const)('encodes alpha=%s accepting %j as %s', (hasAlpha, accepted, expected) => {
    expect(encodedMediaType(hasAlpha, accepted)).toBe(expected)
  })
})
