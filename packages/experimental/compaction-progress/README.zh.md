---
description: "在运行中的压缩行显示你自己的模型服务器已读取多少对话、已写出多少摘要。"
kind: "package-bundle"
---

# @deepseek-ai/dsh-compaction-progress

[English](README.md) | 中文

## 概述

在你自己的模型服务器上压缩对话时，运行中的压缩行会显示摘要请求在该服务器上的进度，例如 `Compacting context for 4m10s… · reading 61,000 / 118,000 tokens, ~2m left`，之后是 `writing 1,200 tokens`。插件读取服务器的 `GET /progress`（DeepSeek-V4.1 CPU 服务器提供该端点），不连接任何其他主机。内置 profile 默认不启用这个实验性 bundle。

## 目录

- [使用本包](#use-this-package)
- [了解实现](#understand-the-implementation)
- [延伸阅读](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与后续工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

`dsh` 安装包把本包作为可选 bundle 提供，内置 profile 默认不启用。在 Web UI 的插件页面开启 **Compaction progress**；它的 [`cordis.patch.yml`](cordis.patch.yml) 会以 `compaction-progress` 条目插入此插件。打开该条目的设置页面即可添加模型服务器、存储其 API 密钥并设置各项时间；保存后无需重启即可生效。列表中没有服务器时，插件不读取任何服务器，并以 info 级别说明一次。同样的设置也可以写在你的 profile 的 `cordis.patch.yml` 或某个 `--patch` overlay 中。

### 配置

写明该服务器服务的 provider（与 [pi-ai 适配器](../../llm/llm-pi-ai/README.zh.md) 中的配置一致）以及它的 `GET /progress` 地址。服务器使用与其他端点相同的 API 密钥；`apiKeyEnv` 指定保存该密钥的凭据，通常就是该 provider 自己的凭据。在设置页面的 API 密钥字段中输入的密钥会以该名称存入凭据存储。

```yaml
- id: compaction-progress
  config:
    servers:
      - provider: local
        progressUrl: http://127.0.0.1:8080/progress
        apiKeyEnv: LOCAL_MODEL_API_KEY
```

| 设置 | 默认值 | 含义 |
|---|---|---|
| `servers` | `[]` | 每个 provider 一项：`provider`、`progressUrl`，以及可选的 `apiKeyEnv`，以 `Authorization: Bearer <key>` 发送；同一 provider 出现两次会被拒绝 |
| `pollIntervalMs` | `5000` | 摘要请求运行期间两次读取之间的间隔，也是首次读取前的等待；500 到 60000 |
| `requestTimeoutMs` | `5000` | 单次读取的时限；100 到 60000 |

服务器每处理完提示词的一个批次（CPU 服务器上为 2048 个 token）才发布一次进度，因此读取频率高于一个批次的用时只会看到相同的计数。

设置变更会作用于运行中的摘要请求：每个请求的下一次读取改用其 provider 当前的服务器，provider 已被移除的请求不再被读取，各项时间从下一次等待或读取起生效。

通过 pi-ai 适配器发送的摘要请求带有 `X-Request-Id` 头。在每个 slot 中以 `request_id` 报告该 id 的服务器按 id 匹配；其他服务器按时间匹配，详见「已知限制与后续工作」。

### 压缩行显示的内容

| 文本 | 含义 |
|---|---|
| `waiting for the model server`、`…, 2 queued` | 摘要请求还没有进入服务器的任何 slot；服务器正在处理其他请求 |
| `reading 61,000 / 118,000 tokens, ~2m left` | 服务器正在读取对话；来自提示词缓存的 token 计为已读，剩余时间是服务器按当前速率给出的估计 |
| `reading the conversation` | 服务器尚未完成对话的分词 |
| `writing 1,200 tokens` | 服务器正在写摘要 |
| `the model server is loading the model` | 服务器应答 HTTP 503：它正在加载模型，尚未处理任何请求 |
| `progress unavailable: …` | 最近一次读取失败：503 以外的 HTTP 状态码、`requestTimeoutMs` 内无应答、无法连接服务器、应答格式不符，或 `apiKeyEnv` 中没有可用密钥；失败原因每次变化时，Host 日志会记录一次对应的 URL |

如果 provider 不在 `servers` 中，或者由其他摘要器处理压缩，压缩行只显示已用时间。

### 读取路由

浏览器读取仅限所有者的 `GET /api/compaction.progress?session=<Session id>`。应答包含 `pollIntervalMs` 和 `progress`：该对话没有运行中的摘要请求时为 `null`，否则包含 `sentAt`、`readAt` 和 `reading`，其中 `state` 为 `waiting`、`reading`、`writing`、`loading` 或 `unavailable`。时间是 dsh 主机时钟上自 Unix 纪元以来的毫秒数。[`src/types.ts`](src/types.ts) 列出了全部字段。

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
## 了解实现

<details>
<summary>实现细节——点击展开</summary>

Host 插件注册一个 `llm/stream` 监听器、一个 `llm-pi-ai/request-headers` 监听器和一个路由；浏览器插件填充运行中压缩行的进度 slot。

| 部分 | 行为 |
|---|---|
| `llm/stream` | 带有 `purpose: 'compaction'`、Session id 且 provider 列在 `servers` 中的请求原样通过，同时 watcher 每隔 `pollIntervalMs` 读取一次该服务器，每次只进行一次读取。Loader 进行 volatile 更新时，watcher 让每个运行中的请求改用其 provider 当前的服务器，并停止读取 provider 已消失的请求。在请求的流结束前，Session 保留最近一次读取；同一 Session 的后续请求会替换它。其他请求直接交给 `next()`。 |
| `llm-pi-ai/request-headers` | 上述请求在 `X-Request-Id` 中携带每个摘要请求各自的随机 UUID。只有在请求头携带了 id 之后，读取才使用该 id，因此通过其他适配器发送的请求按时间匹配。 |
| 匹配请求 | 应答列出服务器的各个 slot。如果请求携带了 id 且服务器报告 `request_id`，具有该 id 的忙碌 slot 就是该请求的 slot。否则按时间查找：摘要请求在发送之后才进入 slot，而应答在到达之前生成，因此该 slot 在服务器时钟上的存在时间不超过请求在 Host 时钟上的存在时间，允许 2 ms 的取整误差；符合条件的最早的忙碌 slot 被视为该请求的 slot。找不到 slot 时，请求处于 `waiting`。 |
| `GET /api/compaction.progress` | 仅限所有者的 Connection Fetch 路由；以 `cache-control: no-store` 返回 JSON，缺少 `session` 时返回 400。 |
| `conversation.chat.compaction.progress` | [ui-chat](../../client/ui-chat/README.zh.md) 运行中压缩行里的浏览器条目。每个 Session 有一个数据源，在压缩行挂载期间按 Host 的 `pollIntervalMs` 读取路由；压缩行的闪烁效果会挂载条目的第二个惰性副本，两者共用该数据源。在该行的压缩开始之前发送的请求，其读取结果不会显示。 |

| 文件 | 作用 |
|---|---|
| [`src/index.ts`](src/index.ts) | Host 插件入口：各监听器、路由和设置变更 |
| [`src/config.ts`](src/config.ts) | 配置 schema 以及每个 provider 一台服务器的规则 |
| [`src/settings-rules.ts`](src/settings-rules.ts) | Host schema 与设置页面共用的取值规则 |
| [`src/server.ts`](src/server.ts) | 一次 `GET /progress` 读取：校验与 slot 匹配 |
| [`src/watcher.ts`](src/watcher.ts) | 按 Session 读取运行中的摘要请求 |
| [`src/client/index.ts`](src/client/index.ts) | 浏览器插件入口与每个 Session 的数据源 |
| [`src/client/ProgressText.tsx`](src/client/ProgressText.tsx) | 压缩行文本 |
| [`src/client/ProgressSettings.tsx`](src/client/ProgressSettings.tsx) | 插件页面条目的设置页面，基于 [ui-primitives](../../client/ui-primitives/README.zh.md) 的列表页面 |

</details>

-----

<a id="further-exploration"></a>
## 延伸阅读

- [Chat](../../client/ui-chat/README.zh.md)——运行中的压缩行及其进度 slot。
- [基础压缩](../../compaction/compaction-basic/README.zh.md)——自动压缩何时运行以及如何请求摘要。
- [pi-ai 适配器](../../llm/llm-pi-ai/README.zh.md)——provider id 与各 provider 的时限。
- [便携 Linux 指南](../../../docs/user/guide/portable-linux.zh.md)——其中「在较慢的模型服务器上进行长对话」一节列出了慢速服务器的 provider 设置。

-----

<a id="model-experience"></a>
## 模型体验

### 压缩进度

#### 模型看到的内容

无。插件不注册工具或系统提示词段落，也不写 Session 事件；它的 `llm/stream` 监听器原样传递 `purpose: 'compaction'` 请求的数据块，它的请求头监听器只添加 HTTP 头 `X-Request-Id`，该头不属于提示词。

#### Token 影响

零。模型请求的消息、工具和设置都没有变化。

#### KV Cache 影响

无。请求前缀不变，`X-Request-Id` 在提示词之外传递，`GET /progress` 只读取计数，不触及服务器的 slot 或提示词缓存。

## 已知限制与后续工作

<a id="known-limitations-and-deferred-work"></a>

- 不报告 `request_id` 的服务器，或通过 pi-ai 以外的适配器发送的摘要请求，按时间匹配：摘要请求匹配在其发送之后开始的最早的忙碌 slot。在这段时间内进入 slot 的其他请求，例如繁忙服务器上更早排队的另一个会话的轮次，会被当作摘要请求显示，直到该请求结束。
- 读取结果只保存在内存中；重新打开的页面从下一次读取开始显示进度。
- 只能读取提供 DeepSeek-V4.1 CPU 服务器 `GET /progress` 字段的服务器。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作背景——点击展开</summary>

`tests/loader-composition.host.spec.ts` 通过 Loader 启动 Web 服务器、Connection、LLM 运行时和本插件，并在回环地址上运行假的 `/progress` 服务器。测试中的 `llm/stream` 监听器代替 provider 适配器并扣住第一个数据块，因此请求运行期间可以通过 HTTP 观察读取结果；它还通过 Loader 条目驱动设置变更。`tests/settings.client.spec.tsx` 覆盖设置页面。

</details>
