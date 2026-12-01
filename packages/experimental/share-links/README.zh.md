---
description: "从用户自己的 dsh Web 服务器分享对话、文件或文件夹的实时只读链接，查看者无需登录 Web UI。"
kind: "package-bundle"
---

# @deepseek-ai/dsh-share-links

[English](README.md) | 中文

## 概述

从你自己的 `dsh web` 服务器分享对话、文件或文件夹（例如生成的网站或图表）的实时只读链接。能访问该服务器且持有链接的任何人无需登录 Web UI 即可阅读所分享的内容，但无法读取其他内容。对话页面在新消息到达时显示它们，文件和文件夹页面提供当前的文件。链接在你停止分享之前一直有效，页面只由该服务器应答。这个已发布的实验性包只有在显式挂载时才会启用。

## 目录

- [使用此包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [进一步探索](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与待办事项](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用此包

`dsh` 安装将此包作为可选 bundle 一同提供，内置 profile 默认不启用它。在 Web UI 的插件页面打开**只读分享链接**；它的 [`cordis.patch.yml`](cordis.patch.yml) 会插入 `share-links` 条目。

### 分享对话、文件或文件夹

在以下任一菜单中选择**分享只读链接**：

- 对话标题栏中的**更多操作**菜单，或侧边栏中该对话的上下文菜单；
- **工作区文件**中文件或文件夹的上下文菜单、聊天中文件引用的上下文菜单，或文件预览路径的上下文菜单。

对话框显示链接以及**复制链接**和**打开**。再次分享同一对话、文件或文件夹时会显示同一个链接。**停止分享**会撤销链接；之后对其任何页面的请求都应答 404。**所有已分享的链接**列出每个有效链接，并各自提供**复制链接**和**停止分享**。

### 查看者看到的内容

| 分享的内容 | 页面 |
|---|---|
| 对话 | **复制会话为 Markdown** 生成的对话记录，渲染为页面：用户消息、最终回复，以及每一轮中较早的助手消息和工具调用（位于折叠区域中）；推理、系统消息和注入的上下文被省略。页面每隔 `liveRefreshMs` 检查一次新消息，当查看者已位于页面末尾时会跟随滚动到末尾。 |
| 文件夹 | 文件夹中有 `index.html` 时显示它，因此生成的网站会以网站形式打开；否则显示其文件和文件夹的列表。文件夹内的每个文件都可通过相对路径打开，网站自身的脚本、样式和数据文件都会加载。 |
| 文件 | 文件本身，HTML、图片、SVG、PDF、音频和视频使用浏览器自带的查看器。不超过 `maxRenderedMarkdownBytes` 的 Markdown 文件渲染为页面；在链接后加 `?raw` 可查看其源文本。其他文本文件（包括源代码）以纯文本显示。 |

文件和文件夹在每次请求时读取，因此之后的修改会在查看者重新加载时显示。名称以 `.` 开头的隐藏文件和文件夹既不会被列出也不会被提供，符号链接只有在其目标仍位于所分享文件夹内时才会被跟随。

### 谁能打开链接

链接使用分享时浏览器打开 dsh 所用的地址，例如 `http://192.0.2.10:3080/share/<id>/`。查看者的浏览器需要能访问该地址，而 Web 服务器只接受它信任的 Host 名称：回环名称、它的绑定地址，以及 `client-connection` 的 `trustedHosts`。要与同事分享，请按照[公开部署](../../../docs/user/guide/public-deployments.zh.md)的说明在同事能访问的地址上提供 dsh，在该地址打开 dsh，并从那里复制链接。从 `http://127.0.0.1:3080` 复制的链接只能在同一台机器上使用。

持有链接的任何人都能阅读它所分享的内容，因此只把链接发给需要阅读的人。如果 Web 服务器没有启用 TLS，链接和页面会以未加密的形式在网络上传输。

### 分享的页面不能做什么

每个页面都在浏览器沙箱中提供，不具有 Web UI 的源。分享的网站的脚本可以运行，但无法读取 Web UI 的 Cookie 或存储，它们对 Web UI API 的请求也会被拒绝。链接只授予对所分享内容的读取：创建、列出和撤销链接的 API 只应答已登录的所有者。

### 配置

| 字段 | 默认值 | 含义 |
|---|---|---|
| `liveRefreshMs` | `3000` | 打开的对话页面两次检查新消息之间的间隔，至少 500 毫秒 |
| `maxListingEntries` | `1000` | 一个文件夹列表最多显示的条目数；列表会说明有多少条目未显示 |
| `maxRenderedMarkdownBytes` | `4194304` | 渲染为页面的 Markdown 文件的最大字节数；更大的文件以纯文本提供 |

在 `$DSH_HOME/profiles/<profile>/cordis.patch.yml` 中设置它们，其中 `dsh web` 的 `<profile>` 为 `web`：

```yaml
- id: share-links
  config:
    liveRefreshMs: 5000
```

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现内部细节 — 点击展开</summary>

`apply` 打开版本为 1 的 `share_links` 存储域，其 `links` 表把分享 id 映射到对应记录；随后在 Connection 的 `/api` 通道上注册三个精确的所有者路由，并在 Web 服务器上注册一个 `/share` 前缀路由。卸载插件会移除这些路由并关闭存储域；记录保留在存储中，因此重启后链接仍然有效。

| 路由 | 访问 | 行为 |
|---|---|---|
| `GET /api/share.list` | 所有者 Peer | 所有有效链接，最新的在前 |
| `POST /api/share.create` | 所有者 Peer | `{ target: 'session', sessionId }` 或 `{ target: 'path', sessionId, path }`；返回同一对话或同一解析后路径已有的链接，否则返回新链接 |
| `POST /api/share.revoke` | 所有者 Peer | `{ id }`；应答 `{ revoked }` |
| `GET /share/<id>/…` | `public` | 分享的页面；不带斜杠的 `/share/<id>` 重定向到 `/share/<id>/` |

分享 id 是以 base64url 编码的 24 个随机字节。对话链接记录其 Session 以及该 Session 的最新标题。路径链接通过 `workspaceFiles.scopeOf` 以 Session 的工作区目录解析相对路径，保存真实路径，并记录它是文件还是文件夹；只有普通文件和目录可以分享。

`public` 路由策略保留请求来源策略中防御 DNS 重绑定的 Host 检查，并接受 GET 和 HEAD 请求而不论其 `Origin` 或 `Sec-Fetch-Site` 头为何。因此从其他网站的页面打开的链接，以及沙箱化分享页面发出的不透明源请求，都能到达该路由。

每个页面请求都读取当前状态。对话页面通过 `sessionQuery.readSession` 读取 Session，用 `formatSessionMarkdown` 格式化，再用 micromark 及其 GFM 扩展渲染 Markdown，渲染时会转义原始 HTML 并去除不安全的链接协议；格式化器自身的可折叠“previous messages”包装是渲染后唯一恢复的 HTML 元素。页面脚本轮询 `live?version=<事件数>`，事件数未变时应答 204，否则应答新的对话记录 HTML。读取失败时应答 503，且不包含错误文本。

文件夹请求对每个路径段只解码一次，并拒绝空的、隐藏的、含分隔符的或格式错误的路径段。目标的真实路径必须位于所分享文件夹的真实路径之内且不经过隐藏条目，并且所分享的路径仍必须是它自身的真实路径。打开文件时不跟随最后一个路径分量上的符号链接，并在文件描述符上再次检查。媒体类型来自扩展名；浏览器不会直接显示的类型（例如 `.ts` 对应的 `video/mp2t`），当前 8 KiB 不含 NUL 字节且能按 UTF-8 解码时改为 `text/plain`。

每个应答都带有 `Content-Security-Policy: sandbox`，允许脚本、表单、弹出窗口、模态对话框和下载，但不允许 `allow-same-origin`；同时带有 `Cache-Control: no-store`、`Referrer-Policy: no-referrer`、`X-Content-Type-Options: nosniff` 和 `Access-Control-Allow-Origin: *`。生成的页面还把样式和脚本限制为每个应答各自的 nonce，图片限制为 `data:` URL，连接限制为页面自身的服务器，并拒绝被嵌入框架。页面文字按查看者的 `Accept-Language` 从 Web UI 的八种语言中选择。

| 文件 | 作用 |
|---|---|
| [`src/index.ts`](src/index.ts) | 插件入口：`Config`、所有者路由和公开页面 |
| [`src/store.ts`](src/store.ts) | 存储域、记录校验和链接注册表 |
| [`src/files.ts`](src/files.ts) | 路径限定、文件打开、媒体类型和列表 |
| [`src/conversation.ts`](src/conversation.ts) | 对话记录渲染和实时更新脚本 |
| [`src/page.ts`](src/page.ts)、[`src/page-text.ts`](src/page-text.ts) | 页面外壳、应答头、Markdown 渲染和查看者文字 |
| [`src/errors.ts`](src/errors.ts) | 文件系统错误分类 |
| [`src/client/`](src/client/) | 菜单操作、分享对话框及其控制器 |

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

- [Session 日志导出](../../session-query/session-log-export/README.zh.md) — 对话页面渲染的 Markdown 对话记录。
- [Web 服务器](../../host/webserver/README.zh.md) — 路由注册与路由策略。
- [客户端连接](../../client/connection/README.zh.md) — 请求来源策略与 `trustedHosts`。
- [实验性包](../README.zh.md) — 这些按需启用的包所属的分组。

-----

<a id="model-experience"></a>
## 模型体验

### 分享链接

#### 模型可见内容

无。创建、打开和撤销链接发生在浏览器和 Web 服务器中。插件不注册工具或系统提示词段落，也不写入 Session 事件；链接记录保存在 `share_links` 存储域中。

#### Token 影响

零。模型请求不会改变。

#### KV Cache 影响

无。请求前缀不会改变。

## 已知限制与待办事项

<a id="known-limitations-and-deferred-work"></a>

- 链接没有过期时间、密码或按查看者的访问控制；在被撤销之前，持有它的任何人都能使用。
- 分享的文件从 Web 服务器自身的文件系统读取。工作区位于其他机器上（例如通过 SSH）的对话无法分享其文件。
- 对话页面以轮询方式检查变化；每次轮询都会读取 Session，Session 有变化时会重新渲染整个对话记录。
- 分享网站中的绝对路径（例如 `/app.js`）相对于 Web 服务器根目录解析，而不是所分享的文件夹；相对路径可以正常工作。
- 文件应答不支持范围请求，因此浏览器在大型视频加载完成之前无法跳转播放位置。
- 对所分享文件夹内部有写权限的进程，可以在限定检查与打开之间把某个目录替换为符号链接；文件描述符上只检查最后一个路径分量。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作上下文 — 点击展开</summary>

`tests/loader-composition.host.spec.ts` 通过 Loader 启动 Web 服务器、Connection、JSON 存储栈和本插件，并通过真实 HTTP 驱动所有者 API 和公开页面，包括 Host、`Origin: null`、跨站、路径穿越和隐藏路径请求。对话框中的**打开**链接和对话页面的轮询需要真实浏览器才能观察沙箱效果；修改应答头后，请用 `dsh web` 和浏览器检查它们。

</details>
