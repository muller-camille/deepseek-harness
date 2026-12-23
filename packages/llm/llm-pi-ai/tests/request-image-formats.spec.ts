/** A route that decodes only some image formats receives every attached image in one of them. */
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import LocalAttachmentStore from '@deepseek-ai/dsh-attachment-local'
import LlmRuntime, { createUserMessage } from '@deepseek-ai/dsh-llm'
import * as LlmPiAi from '../src/index.ts'
import { assemble } from './assemble.ts'
import { closeMockServers, mockServer } from './mock-server.ts'

/** A 1x1 transparent lossless WebP, the format a llama.cpp server cannot decode. */
const WEBP = Uint8Array.from(Buffer.from('UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==', 'base64'))

const homes: string[] = []
afterEach(async () => {
  vi.unstubAllEnvs()
  await closeMockServers()
  await Promise.all(homes.splice(0).map(home => rm(home, { recursive: true, force: true })))
})

/**
 * Send one message carrying the WebP attachment through a custom OpenAI-compatible route.
 * @param route - extra provider fields.
 * @returns the request body the server received.
 */
async function sendWebp(route: Record<string, unknown>): Promise<string> {
  vi.stubEnv('PI_TEST_KEY', 'test-key')
  const server = await mockServer([{ status: 400, body: JSON.stringify({ error: { message: 'stop after the request' } }) }])
  const dshHome = await mkdtemp(join(tmpdir(), 'dsh-pi-image-formats-'))
  homes.push(dshHome)
  const ctx = new Context()
  try {
    await ctx.plugin(LlmRuntime)
    await ctx.plugin(LocalAttachmentStore, { dshHome })
    await ctx.plugin(LlmPiAi, {
      providers: {
        'local-llama': {
          api: 'openai-completions', baseURL: `${server.url}/v1`, apiKeyEnv: 'PI_TEST_KEY',
          models: [{ id: 'local', input: ['text', 'image'] }], ...route,
        },
      },
    })
    const attachment = await ctx.attachments.saveImage({ data: WEBP, mediaType: 'image/webp' })
    const result = await assemble(ctx, {
      provider: 'local-llama',
      model: 'local',
      messages: [createUserMessage({ content: [{ type: 'image', attachment }], source: { kind: 'user' } })],
    })
    if (server.requests.length === 0) throw new Error(`no request reached the server: ${JSON.stringify(result.finish)}`)
    return JSON.stringify(server.requests[0])
  } finally {
    await ctx.fiber.dispose()
  }
}

describe('requestImageMediaTypes on a pi-ai route', () => {
  it('re-encodes an attached WebP image as PNG for a route that decodes PNG and JPEG', async () => {
    const body = await sendWebp({ requestImageMediaTypes: ['image/png', 'image/jpeg'] })
    expect(body).toContain('data:image/png;base64,')
    expect(body).not.toContain('data:image/webp')
  })

  it('sends the WebP image unchanged without the setting', async () => {
    const body = await sendWebp({})
    expect(body).toContain('data:image/webp;base64,')
  })
})
