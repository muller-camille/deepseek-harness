/** Shared quality ladder and lazy candidate execution for normalization and request-image encoders. */

import type { Sharp } from 'sharp'
import type { ImageMediaType } from '@deepseek-ai/dsh-attachment'

/** Shared ladder for both encoders: spaced so each step buys a real size reduction. */
export const IMAGE_ENCODING_QUALITIES = [85, 75, 60] as const
/** Fixed lossy-WebP effort; deeper search costs 3-4x encode time for about 5% size. */
export const WEBP_ENCODING_EFFORT = 0

/** One ladder output carrying its complete bytes and exact facts. */
export interface EncodedImage {
  data: Uint8Array
  mediaType: 'image/jpeg' | 'image/webp' | 'image/png'
  width: number
  height: number
}

async function encode(pipeline: Sharp, mediaType: 'image/jpeg' | 'image/webp', quality: number): Promise<EncodedImage> {
  const encoded = mediaType === 'image/webp'
    ? pipeline.webp({ quality, effort: WEBP_ENCODING_EFFORT })
    : pipeline.jpeg({ quality })
  return encodedFrom(encoded, mediaType)
}

async function encodedFrom(encoded: Sharp, mediaType: EncodedImage['mediaType']): Promise<EncodedImage> {
  const { data, info } = await encoded.toBuffer({ resolveWithObject: true })
  return { data: new Uint8Array(data), mediaType, width: info.width, height: info.height }
}

/**
 * Choose the codec for one source: WebP keeps an alpha channel and JPEG serves opaque images. When `accepted` excludes
 * the preferred codec, a transparent source falls back to PNG, and an opaque one to WebP, then PNG.
 * @param hasAlpha - decoded source alpha fact.
 * @param accepted - formats the destination decodes; absent accepts every format. It includes PNG or WebP.
 * @returns the codec of the ladder.
 */
export function encodedMediaType(hasAlpha: boolean, accepted?: readonly ImageMediaType[]): EncodedImage['mediaType'] {
  const allows = (mediaType: ImageMediaType): boolean => accepted === undefined || accepted.includes(mediaType)
  if (!hasAlpha && allows('image/jpeg')) return 'image/jpeg'
  if (allows('image/webp')) return 'image/webp'
  return 'image/png'
}

/**
 * Build the lazy encoder ladder for one prepared pipeline in the codec {@link encodedMediaType} chooses: three
 * decreasing qualities for WebP and JPEG, one lossless candidate for PNG.
 * @param prepared - sized sRGB pipeline; cloned per candidate.
 * @param hasAlpha - decoded source alpha fact selecting the codec.
 * @param accepted - formats the destination decodes; absent accepts every format.
 * @returns encoders ordered from highest to lowest ladder quality.
 */
export function encodingLadder(
  prepared: Sharp,
  hasAlpha: boolean,
  accepted?: readonly ImageMediaType[],
): Array<() => Promise<EncodedImage>> {
  const mediaType = encodedMediaType(hasAlpha, accepted)
  if (mediaType === 'image/png') return [() => encodedFrom(prepared.clone().png(), 'image/png')]
  return IMAGE_ENCODING_QUALITIES.map(quality => (
    () => encode(prepared.clone(), mediaType, quality)
  ))
}

/** One encoded candidate carrying its complete bytes. */
export interface EncodedCandidate {
  data: Uint8Array
}

/** Result of exhausting candidates at one raster size without a fitting output. */
export interface ExhaustedEncoding<T extends EncodedCandidate> {
  smallest: T
}

/**
 * Execute encoding candidates in preference order and stop after the first fitting output.
 * @param attempts - lazy encoders ordered from preferred to fallback representation.
 * @param imageTargetBytes - positive encoded-byte target.
 * @returns the first fitting candidate, otherwise the smallest completed fallback.
 */
export async function encodeFirstWithinLimit<T extends EncodedCandidate>(
  attempts: readonly (() => Promise<T>)[],
  imageTargetBytes: number,
): Promise<T | ExhaustedEncoding<T>> {
  const [first, ...remaining] = attempts
  if (first === undefined) throw new Error('image encoding requires at least one candidate')
  let smallest = await first()
  if (smallest.data.byteLength <= imageTargetBytes) return smallest
  for (const attempt of remaining) {
    const candidate = await attempt()
    if (candidate.data.byteLength <= imageTargetBytes) return candidate
    if (candidate.data.byteLength < smallest.data.byteLength) {
      smallest = candidate
    }
  }
  return { smallest }
}

/**
 * Whether a lazy encoding result exhausted every candidate at one size.
 * @param result - first fitting candidate or exhausted result.
 * @returns whether every candidate exceeded the byte target.
 */
export function isExhaustedEncoding<T extends EncodedCandidate>(
  result: T | ExhaustedEncoding<T>,
): result is ExhaustedEncoding<T> {
  return 'smallest' in result
}
