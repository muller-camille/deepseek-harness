/**
 * Configuration of the QQ official-bot adapter.
 *
 * Group (群聊) and C2C (单聊) only:
 * - `transport: 'ws' | 'none'` — `'none'` runs the adapter as a REST-only client without opening a gateway session.
 * - `passive.seqBase` defaults to **2**, not 1: `msg_seq` is deduplicated server-side per `(msg_id, msg_seq)`.
 *
 * @module @deepseek-ai/cordis-plugin-im-adapter-qq/config
 */

import z from '@deepseek-ai/schemastery'
import { WsClientConfig } from '@deepseek-ai/cordis-plugin-im-core'

/** Gateway intents this adapter needs; the platform's other families are 频道/论坛-only. */
export const Intents = {
  /** `GROUP_AT_MESSAGE_CREATE` (群 @机器人) and `C2C_MESSAGE_CREATE` (单聊). */
  USER_MESSAGE: 1 << 25,
  /** `INTERACTION_CREATE` (button clicks). */
  INTERACTIONS: 1 << 26,
} as const

/** Default `intents`: `USER_MESSAGE | INTERACTIONS`. */
export const DEFAULT_INTENTS = Intents.USER_MESSAGE | Intents.INTERACTIONS

/** Production REST host; `sandbox` prefixes `sandbox.` onto it. */
export const DEFAULT_BASE_URL = 'https://api.sgroup.qq.com/'

/**
 * Access-token endpoint; `config.tokenUrl` overrides it.
 */
export const DEFAULT_TOKEN_URL = 'https://bots.qq.com/app/getAppAccessToken'

/** Passive-reply windows and budgets per chat type. */
export interface PassiveConfig {
  /** Passive reply window of a group message: 5 minutes from `GROUP_AT_MESSAGE_CREATE`. */
  groupWindowMs: number
  /** Passive reply window of a C2C message: 60 minutes from `C2C_MESSAGE_CREATE`. */
  c2cWindowMs: number
  /** Replies the platform accepts per group message. */
  groupReplies: number
  /** Replies the platform accepts per C2C message. */
  c2cReplies: number
  /** First `msg_seq` of a passive reply; 2 by default. */
  seqBase: number
}

export const PassiveConfig: z<PassiveConfig> = z.object({
  groupWindowMs: z.natural().role('ms').default(5 * 60 * 1000).description('How long a group message accepts passive replies.'),
  c2cWindowMs: z.natural().role('ms').default(60 * 60 * 1000).description('How long a C2C message accepts passive replies.'),
  groupReplies: z.natural().default(5).description('Largest number of passive replies to one group message.'),
  c2cReplies: z.natural().default(4).description('Largest number of passive replies to one C2C message.'),
  seqBase: z.natural().default(2).description('First msg_seq of a passive reply.'),
}).description('Passive reply settings')

/** Adapter configuration. */
export interface QQConfig {
  /** Bot AppID; also the `qq:<appId>` bot id and the `X-Union-Appid` header. */
  appId: string
  /** Bot AppSecret (token endpoint only). */
  secret: string
  /** Talk to `sandbox.api.sgroup.qq.com` instead of the production host. */
  sandbox: boolean
  /** REST base URL; `sandbox` rewrites its host prefix. */
  baseUrl: string
  /** Access-token endpoint. */
  tokenUrl: string
  /** Gateway intents; default `USER_MESSAGE | INTERACTIONS`. */
  intents: number
  /** Send markdown (`msg_type: 2`) instead of plain text (`msg_type: 0`); selects the `markdown` mode. */
  markdown: boolean
  /**
 * Send a custom keyboard with markdown messages (needs the platform permission). Markdown only: with
 * `markdown: false` the flag has no effect (`QQBot.keyboardEnabled`).
 */
  keyboard: boolean
  /**
 * Enable the C2C `stream_messages` driver; groups always use the buffered `final` strategy.
 *
 * **`false` by default**, because a desktop QQNT client renders a streamed message as
 * `[暂不支持该消息类型，请用最新版手机 QQ 查看]`. The leftover room of a streamed message is also small and each
 * chunk spends a passive reply of the same event.
 */
  stream: boolean
  /** How `<a>` is rendered: `'text'` drops non-whitelisted URLs to their label, `'keep'` keeps them. */
  linkPolicy: 'text' | 'keep'
  /** Passive-reply windows, budgets and `msg_seq` base. */
  passive: PassiveConfig
  /** `'ws'` runs the gateway; `'none'` is REST-only. */
  transport: 'ws' | 'none'
  /** Gateway client retry policy (core `WsClientConfig`). */
  ws: WsClientConfig
}

export const Config: z<QQConfig> = z.object({
  appId: z.string().required().description('Bot AppID.'),
  secret: z.string().role('secret').required().description('Bot AppSecret.'),
  sandbox: z.boolean().default(false).description('Use the sandbox environment.'),
  baseUrl: z.string().role('url').default(DEFAULT_BASE_URL).description('REST server URL.'),
  tokenUrl: z.string().role('url').default(DEFAULT_TOKEN_URL).description('URL that issues the access_token.'),
  intents: z.bitset(Intents).default(DEFAULT_INTENTS).description('Gateway events to subscribe to.'),
  markdown: z.boolean().default(false).description('Send markdown messages (msg_type 2).'),
  keyboard: z.boolean().default(false).description('Attach a custom keyboard to markdown messages (requires the platform permission).'),
  stream: z.boolean().default(false).description('Stream C2C replies with stream_messages (off by default, because desktop QQNT cannot show streamed messages).'),
  linkPolicy: z.union(['text', 'keep'] as const).default('text').description('How link elements are rendered.'),
  passive: PassiveConfig,
  transport: z.union(['ws', 'none'] as const).default('ws').description('Inbound transport.'),
  ws: WsClientConfig,
}).description('QQ bot adapter settings')

/**
 * REST host actually used, with the trailing slash `serialize`/`resolveBaseUrl` rely on and the sandbox prefix applied.
 *
 * @param config - adapter configuration.
 * @returns base URL ending in `/`.
 */
export function resolveBaseUrl(config: Pick<QQConfig, 'baseUrl' | 'sandbox'>) {
  const baseUrl = config.baseUrl.replace(/\/?$/, '/')
  return config.sandbox ? baseUrl.replace(/^(https?:\/\/)/, '$1sandbox.') : baseUrl
}
