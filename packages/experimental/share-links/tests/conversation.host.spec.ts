import { describe, expect, it } from 'vitest'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { ToolCallId } from '@deepseek-ai/dsh-llm'
import { conversationScript, renderConversation } from '../src/conversation.ts'
import { assistant, conversation, end, start, user } from './events.ts'

describe('renderConversation', () => {
  it('renders the transcript with escaped HTML and only the formatter collapsible wrappers', async () => {
    const events = conversation([
      'Done. See [docs](https://example.test/docs) and [bad](javascript:alert(1)).',
      '',
      '<script>alert(1)</script><img src=x onerror=alert(1)>',
      '',
      '<details><summary>9 previous messages</summary>',
      '',
      '| a | b |',
      '| - | - |',
      '| 1 | 2 |',
    ].join('\n'))
    const render = await renderConversation(events)
    expect(render.version).toBe(events.length)
    expect(render.title).toBe('Release <plan>')
    expect(render.html).toContain('<h1>Release &lt;plan&gt;</h1>')
    expect(render.html).toContain('<details><summary>2 previous messages</summary>')
    expect(render.html.match(/<details>/gu)).toHaveLength(2)
    expect(render.html.match(/<\/details>/gu)).toHaveLength(1)
    expect(render.html).toContain('&lt;b&gt;site&lt;/b&gt;')
    expect(render.html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
    expect(render.html).not.toContain('<script')
    expect(render.html).not.toContain('<img')
    expect(render.html).not.toContain('javascript:')
    expect(render.html).toContain('<a href="https://example.test/docs">docs</a>')
    expect(render.html).toContain('<table>')
    expect(render.html).not.toMatch(/dshshare[0-9a-f]{24}/u)
  })

  it('writes the singular wrapper for one earlier message and renders an untitled log', async () => {
    const render = await renderConversation([
      start(1), user(2, 'hi'),
      assistant(3, [{ type: 'text', text: 'thinking aloud' }, { type: 'tool-call', id: brandString<ToolCallId>('c'), name: 'noop', arguments: '{}' }]),
      assistant(4, [{ type: 'text', text: 'final' }]),
      end(5),
    ])
    expect(render.title).toBe('Untitled Session')
    expect(render.html).toContain('<details><summary>1 previous message</summary>')
    expect((await renderConversation([])).html).toBe('<h1>Untitled Session</h1>\n')
  })
})

describe('conversationScript', () => {
  it('polls the live route at the configured interval and reports revocation', () => {
    const script = conversationScript(2500, 'Gone "now"')
    expect(script).toContain("fetch('live?version=' + version")
    expect(script).toContain('setTimeout(poll, 2500)')
    expect(script).toContain('detail.textContent = "Gone \\"now\\""')
  })
})
