---
description: "Show on the running compaction row how far your own model server has read the conversation and how much of the summary it has written."
kind: "package-bundle"
---

# @deepseek-ai/dsh-compaction-progress

English | [中文](README.zh.md)

## Summary

While a conversation is compacted on your own model server, the running compaction row shows where the summary request is on that server, for example `Compacting context for 4m10s… · reading 61,000 / 118,000 tokens, ~2m left`, then `writing 1,200 tokens`. The plugin reads the server's `GET /progress`, which the DeepSeek-V4.1 CPU server answers, and contacts no other host. Shipped profiles leave this experimental bundle off.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

The `dsh` installation ships this package as an optional bundle that shipped profiles leave off. Switch on **Compaction progress** on the Web UI's Plugins page; its [`cordis.patch.yml`](cordis.patch.yml) inserts this plugin as the row `compaction-progress`. Open the row's settings page to add model servers, store their API keys, and set the timings; a save applies without a restart. While no server is listed, the plugin reads nothing and says so once at info level. The same settings can be written in your profile's `cordis.patch.yml` or in a `--patch` overlay.

### Configure

Name the provider whose requests the server serves, as configured for the [pi-ai adapter](../../llm/llm-pi-ai/README.md), and the URL of its `GET /progress`. The server reads the same API key as its other endpoints; `apiKeyEnv` names the credential that holds it, usually the provider's own. A key typed into the settings page's API key field is saved in the credential store under that name.

```yaml
- id: compaction-progress
  config:
    servers:
      - provider: local
        progressUrl: http://127.0.0.1:8080/progress
        apiKeyEnv: LOCAL_MODEL_API_KEY
```

| Setting | Default | Meaning |
|---|---|---|
| `servers` | `[]` | One entry per provider: `provider`, `progressUrl`, and optional `apiKeyEnv`, sent as `Authorization: Bearer <key>`; a provider listed twice is refused |
| `pollIntervalMs` | `5000` | Time between readings while a summary request runs, and before the first; 500 to 60000 |
| `requestTimeoutMs` | `5000` | Budget for one reading; 100 to 60000 |

The server publishes its progress once per batch of the prompt, 2048 tokens on the CPU server, so reading it more often than a batch takes shows the same counts.

A settings change reaches running summary requests: each takes its next reading from its provider's current server, a request whose provider was removed is no longer read, and the timings apply from the next wait or reading.

A summary request sent through the pi-ai adapter carries an `X-Request-Id` header. A server that reports that id per slot as `request_id` is matched by it; any other server is matched by time, as Known Limitations and Deferred Work describes.

### What the row shows

| Text | Meaning |
|---|---|
| `waiting for the model server`, `…, 2 queued` | No server slot holds the summary request yet; the server is busy with another request |
| `reading 61,000 / 118,000 tokens, ~2m left` | The server is reading the conversation; tokens from its prompt cache count as read, and the time left is the server's estimate at its current rate |
| `reading the conversation` | The server has not tokenized the conversation yet |
| `writing 1,200 tokens` | The server is writing the summary |
| `the model server is loading the model` | The server answered HTTP 503: it is loading its model and serves no request yet |
| `progress unavailable: …` | The latest reading failed: an HTTP status other than 503, no answer within `requestTimeoutMs`, an unreachable server, an unexpected answer, or no usable key behind `apiKeyEnv`; the Host log names the URL once per change of failure |

A compaction on a provider that is not in `servers`, or one that another summarizer handles, shows only the elapsed time.

### Read the route

The browser reads the owner-only `GET /api/compaction.progress?session=<Session id>`. Its answer holds `pollIntervalMs` and `progress`: `null` while no summary request of that conversation runs, otherwise `sentAt`, `readAt`, and `reading`, whose `state` is `waiting`, `reading`, `writing`, `loading`, or `unavailable`. Times are milliseconds since the Unix epoch on the dsh host's clock. [`src/types.ts`](src/types.ts) lists every field.

```json
{
  "pollIntervalMs": 5000,
  "progress": {
    "sentAt": 1796300000200,
    "readAt": 1796300250300,
    "reading": { "state": "reading", "doneTokens": 61000, "totalTokens": 118000, "tokensPerSecond": 390.5, "etaMs": 146000 }
  }
}
```

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The Host plugin registers one `llm/stream` listener, one `llm-pi-ai/request-headers` listener, and one route; the browser plugin fills the running compaction row's progress slot.

| Part | Behavior |
|---|---|
| `llm/stream` | A request with `purpose: 'compaction'`, a Session id, and a provider listed in `servers` passes through unchanged while the watcher reads that server every `pollIntervalMs`, one reading at a time. On the Loader's volatile update, the watcher points each running request at its provider's current server and stops reading one whose provider is gone. The Session keeps the latest reading until the request's stream ends; a later request of the same Session replaces it. Every other request goes to `next()` untouched. |
| `llm-pi-ai/request-headers` | The same requests get a random UUID per summary request in `X-Request-Id`. Readings send the id only after the header carried it, so a request sent through another adapter is matched by time. |
| Matching the request | The answer lists the server's slots. When the request carried its id and the server reports `request_id`, the busy slot with that id is the request's. Otherwise the slot is found by time: the summary request took its slot after it was sent, and the answer was made before it arrived, so its slot's age on the server clock is at most the request's age on the Host clock, give or take 2 ms of rounding; the oldest busy slot that fits is taken as the request's. With no slot found, the request is `waiting`. |
| `GET /api/compaction.progress` | Owner-only Connection Fetch route; answers JSON with `cache-control: no-store`, or 400 without `session`. |
| `conversation.chat.compaction.progress` | The browser entry in [ui-chat](../../client/ui-chat/README.md)'s running compaction row. Each Session has one source that reads the route while the row is mounted, at the Host's `pollIntervalMs`; the row's shimmer mounts a second, inert copy of the entry, and both share that source. A reading of a request sent before the row's compaction started is not shown. |

| File | Role |
|---|---|
| [`src/index.ts`](src/index.ts) | Host plugin entry: listeners, route, and settings changes |
| [`src/config.ts`](src/config.ts) | Configuration schema and the one-server-per-provider rule |
| [`src/settings-rules.ts`](src/settings-rules.ts) | Value rules the Host schema and the settings page share |
| [`src/server.ts`](src/server.ts) | One reading of `GET /progress`: validation and slot matching |
| [`src/watcher.ts`](src/watcher.ts) | Per-Session readings of running summary requests |
| [`src/client/index.ts`](src/client/index.ts) | Browser plugin entry and the per-Session sources |
| [`src/client/ProgressText.tsx`](src/client/ProgressText.tsx) | Row text |
| [`src/client/ProgressSettings.tsx`](src/client/ProgressSettings.tsx) | Settings page on the Plugins page row, built on the [ui-primitives](../../client/ui-primitives/README.md) list page |

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [Chat](../../client/ui-chat/README.md) — the running compaction row and its progress slot.
- [Basic compaction](../../compaction/compaction-basic/README.md) — when automatic compaction runs and how it asks for a summary.
- [pi-ai adapter](../../llm/llm-pi-ai/README.md) — provider ids and per-provider time limits.
- [Portable Linux guide](../../../docs/user/guide/portable-linux.md) — its section "Long conversations on a slow model server" lists the provider settings for a slow server.

-----

<a id="model-experience"></a>
## Model Experience

### Compaction progress

#### What the model sees

Nothing. The plugin registers no tool or system-prompt section and writes no Session event; its `llm/stream` listener passes the `purpose: 'compaction'` request's chunks through unchanged, and its header listener adds only the HTTP header `X-Request-Id`, which is not part of the prompt.

#### Token effect

Zero. No message, tool, or setting of a model request changes.

#### KV Cache effect

None. The request prefix does not change, `X-Request-Id` travels outside the prompt, and `GET /progress` reads counts without touching the server's slots or prompt cache.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- A server that does not report `request_id`, or a summary request sent through an adapter other than pi-ai, is matched by time: the summary request is matched to the oldest busy slot that started after it was sent. Another request that gets a slot in that time, such as another session's turn queued earlier on a busy server, is shown in its place until it ends.
- Readings live in memory; a reopened page shows progress from the next reading on.
- Only servers that answer the DeepSeek-V4.1 CPU server's `GET /progress` fields can be read.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

`tests/loader-composition.host.spec.ts` boots the Web server, Connection, the LLM runtime, and this plugin through the Loader with fake `/progress` servers on loopback. A test `llm/stream` listener stands in for the provider adapter and holds the first chunk, so readings are observable over HTTP while the request runs; it also drives settings changes through the Loader entry. `tests/settings.client.spec.tsx` covers the settings page.

</details>
