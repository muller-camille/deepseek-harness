# 运行便携式 Linux 发行版

[English](portable-linux.md) | 中文

便携式 Linux 发行版可在 glibc 2.28 或更新版本的 x86_64 Linux 主机上运行 DeepSeek Harness，包括 Red Hat Enterprise Linux 8.10，无需安装 Node.js 或任何系统软件包。一个归档包含 `dsh` 命令、Web UI、搜索与命令沙箱辅助程序，以及本指南。

## 1. 下载并解压

从发布页面下载 `dsh-<version>-linux-x64.tar.gz` 和 `dsh-<version>-linux-x64.tar.gz.sha256`，然后在你拥有的目录中校验并解压归档。整个过程不需要 root 权限。每个合并进 `master` 的变更都会发布一个标签为 `portable-linux-v<version>-<commit>` 的预发布版本；最新的一个包含最新的变更。

```sh
sha256sum -c dsh-<version>-linux-x64.tar.gz.sha256
tar -xzf dsh-<version>-linux-x64.tar.gz
dsh-<version>-linux-x64/dsh --version
```

所有命令都通过解压目录顶层的 `dsh` 启动器运行。如需直接按名称运行，把它链接到 `PATH` 中的某个目录，例如 `ln -s "$PWD/dsh-<version>-linux-x64/dsh" ~/.local/bin/dsh`。

## 2. 启动 Web UI

切换到 Agent（智能体）应当工作的项目目录，然后启动 Web UI。如果没有创建链接，请使用启动器的完整路径运行。

```sh
cd ~/my-project
dsh web --no-open
```

命令会打印类似 `http://127.0.0.1:3080/?token=...` 的地址。请打开完整地址；其中的令牌用于认证浏览器。服务器只接受来自本机的连接。

如需从另一台计算机使用 Web UI，请在那台计算机上通过 SSH 转发端口，然后在那里打开打印出的地址：

```sh
ssh -L 3080:127.0.0.1:3080 user@rhel-host
```

[在反向代理之后发布 Web UI](./public-deployments.zh.md) 介绍如何绑定其他地址。

## 3. 配置模型和工作区

打开**设置 → 模型**并输入 DeepSeek API 密钥，或者在启动 `dsh` 前设置 `DEEPSEEK_API_KEY`。然后选择**选择工作区**并添加你的项目目录。在没有桌面工具 `xdg-user-dir` 的主机上，Web UI 会提示无法创建默认工作区；选择工作区即可解决。[Web UI 指南](./index.zh.md)从这里继续。

## 其他模式

启动器可以运行所有 CLI 模式。例如，下面的命令运行一个任务并打印最终回答：

```sh
dsh --profile headless "Summarize this repository"
```

[CLI 参考](../../../apps/cli/README.zh.md)列出了所有模式。

## 只使用你自己的模型服务器

发行版还提供 `dsh-<version>-linux-x64-local.tar.gz`，它从不连接 DeepSeek 运营的服务；在上面的步骤中用它代替标准归档即可。它的启动器会为所启动的 profile 加上 `libexec/local-only/` 中的覆盖层，从而禁用 DeepSeek 模型路由及其模型列表、DeepSeek 账号登录、DeepSeek 网页搜索与抓取、只有官方 DeepSeek 请求才携带的请求扩展，以及向 DeepSeek OpenTelemetry 收集器上传反馈。此后模型只来自你添加的提供方，`web_search` 会报告没有可用的搜索提供方。

以外部服务为用途的可选插件仍列在**插件**中，默认关闭；在不得访问外部的主机上请保持关闭：**语音朗读**和**语音输入**（DeepSeek 语音 API）、**思考过程机器翻译**（Bing 或 Google）、**LiveShare 会话分享**、**自定义插件索引**、**变更请求与工作树**（GitHub 或 GitLab）、**Claude Code** 和 **Codex** 子 Agent、**连接器**，以及飞书、企业微信、钉钉、腾讯会议、腾讯文档、Notion 和 Linear 插件。

在**设置 → 模型 → 添加模型提供方 → 自定义模型 API** 中添加你的服务器，或者写入 `~/.dsh/profiles/web/cordis.patch.yml`。`apiKeyEnv` 填写保存密钥的环境变量名，而不是密钥本身：

```yaml
- id: llm-pi-ai
  config:
    providers:
      my-server:
        apiKeyEnv: MY_SERVER_API_KEY
        api: openai-completions
        baseURL: http://model-host:8080/v1
        models:
          - id: my-model
            contextWindow: 32768
```

设置该变量后启动 Web UI，例如 `MY_SERVER_API_KEY=... dsh web --no-open`，然后在输入框的模型选择器中选择该模型。[配置模型](./providers.zh.md)介绍了自托管服务器常需要的协议、推理和请求兼容性设置。

## 在较慢的模型服务器上进行长对话

当对话接近模型的上下文窗口时，dsh 会压缩对话：让同一个模型总结较早的历史，然后基于摘要继续。对于在 CPU 上运行的模型，一次摘要可能需要很多分钟，因为服务器要先读取整个对话才会发送任何内容。压缩进行期间，对话中会显示 **正在压缩，已用时 4分10秒…** 行，因此较慢的压缩不会看起来像卡住了。

在这类服务器上，上一节提供方条目中的以下三个设置可以让压缩正常工作：

```yaml
- id: llm-pi-ai
  config:
    providers:
      my-server:
        apiKeyEnv: MY_SERVER_API_KEY
        api: openai-completions
        baseURL: http://model-host:8080/v1
        streamIdleTimeoutMs: 3600000
        timeoutMs: 7200000
        models:
          - id: my-model
            contextWindow: 131072
```

- `contextWindow` 必须等于服务器启动时的上下文大小，例如 llama.cpp 的 `-c`，或 `GET /props` 报告的 `n_ctx`。没有该字段的模型条目使用提供方的 `defaultContextWindow`（未设置时为 1,000,000 个 token），因此压缩开始得太晚，摘要请求本身也会超出服务器的上下文。
- `streamIdleTimeoutMs` 是请求可以保持无响应的时长，默认五分钟；在 CPU 上读取 100,000 个 token 可能需要更久。
- `timeoutMs` 限制整个请求的时长，包括以 CPU 速度写出的长摘要。

## 连接你的 Wiki、Oracle 和 Kibana

三个实验性插件让 Agent 以只读方式访问你网络中的系统。它们默认关闭。在**插件**中开启后，打开其条目的设置页面：Wiki 和 Oracle 条目各保存一个 Wiki 或数据库列表，保存后每项设置即生效。这些设置也可以写入 `~/.dsh/profiles/web/cordis.patch.yml`：

| 插件 | 工具 | 设置 |
|---|---|---|
| **本地 Wiki（MediaWiki）** | `wiki_search`、`wiki_read` | `wikis`：每个 Wiki 的 `id` 和其 `api.php` 地址 `apiUrl` |
| **Oracle 数据库（只读）** | `oracle_schema`、`oracle_query` | `databases`：每个数据库的 `id`、`connectString`、`user`，以及保存密码的凭据名 `passwordEnv` |
| **Kibana 日志与仪表板** | `kibana_data_views`、`kibana_fields`、`kibana_search`、`kibana_saved_objects`、`kibana_saved_object` | `url`，加上 `username` 和 `passwordEnv`，或 `apiKeyEnv` |

```yaml
- id: mediawiki
  config:
    wikis:
      - id: it
        apiUrl: http://wiki.intranet/w/api.php
- id: oracle-db
  config:
    databases:
      - id: reports
        connectString: dbhost:1521/ORCLPDB1
        user: report_reader
        passwordEnv: ORACLE_REPORTS_PASSWORD
- id: kibana
  config:
    url: http://kibana.intranet:5601
    username: dsh_reader
    passwordEnv: KIBANA_PASSWORD
```

在设置页面中存储 Oracle 密码，或设置好密码变量后启动 `dsh`，例如 `ORACLE_REPORTS_PASSWORD=... KIBANA_PASSWORD=... dsh web --no-open`；主机使用 HTTP 代理时，把这三台主机加入 `no_proxy`。请使用只能读取的数据库和 Kibana 账号。[MediaWiki](../../../packages/experimental/mediawiki/README.zh.md)、[Oracle](../../../packages/experimental/oracle-db/README.zh.md) 和 [Kibana](../../../packages/experimental/kibana/README.zh.md) 参考文档介绍了全部设置和限制。

## 分享只读链接

默认关闭的**只读分享链接**插件可以为对话、文件或文件夹生成链接，能访问你的 `dsh web` 服务器的任何人无需登录即可打开。在**插件**中开启它，然后在对话的**更多操作**菜单中，或在**工作区文件**中文件或文件夹的上下文菜单中选择**分享只读链接**。对话页面会在新消息到达时显示它们；含有 `index.html` 的文件夹（例如生成的图表或网站）会以网站形式打开。在同一对话框中点击**停止分享**即可撤销链接。

链接使用你打开 dsh 时的地址，因此通过 SSH 隧道从 `http://127.0.0.1:3080` 复制的链接只能在那台机器上使用。要与同事分享，请在他们能访问的地址上启动 Web UI，例如 `dsh web --no-open --host 192.0.2.10`，并从 `http://192.0.2.10:3080` 复制链接。页面只来自你的 dsh 服务器，不会上传到任何地方。[分享链接参考](../../../packages/experimental/share-links/README.zh.md)介绍了每种页面显示的内容及其限制。

## 使用 LDAP 登录代替令牌链接

Web UI 内置默认关闭的 **LDAP 登录**，它会用登录页面代替输出的令牌链接，并在你的目录中校验用户名和密码。打开**设置 → LDAP 登录**，填写目录 URL、服务账号及其密码、搜索基准和允许的用户，然后打开**启用 LDAP 登录**并保存。修改无需重启即可生效。

在隐私窗口中打开 Web UI 地址，用列出的账号登录，然后在 `~/.dsh/profiles/web/cordis.patch.yml` 中写入 `- id: authentication-token` 和 `disabled: true` 并重启 dsh，以关闭令牌链接。移除用户或关闭登录会让相应用户立即退出登录。每个允许的用户都拥有完整的所有者权限；使用 `ldap://` 时，密码会以未加密的形式在网络上传输。[LDAP 登录参考](../../../packages/host/authentication-ldap/README.zh.md)介绍了 profile 文件中的设置、Active Directory 过滤器、StartTLS 和恢复方法。

## 使用你自己的 Chrome 浏览

通过随附的浏览器扩展，Agent 可以在你计算机上的 Chrome 中使用你的已登录会话打开、读取和操作网页。扩展经由 Web UI 标签页连接，因此你的计算机上不会监听任何端口。

1. 在 Web UI 中打开**插件**，开启**浏览器操作（你的 Chrome）**。
2. 把归档中的 `browser-extension` 目录复制到打开 Web UI 的计算机上。在 Chrome 中打开 `chrome://extensions`，开启**开发者模式**，选择**加载已解压的扩展程序**，然后选择该目录。
3. 在扩展的选项中添加 Web UI 地址，然后添加 Agent 可以使用的每个站点。

Agent 浏览期间请保持 Web UI 标签页打开；它在名为 "DSH agent" 的标签页组中工作。[浏览器桥接参考](../../../packages/experimental/browser-use-extension-bridge/README.zh.md)介绍了这些工具及其限制。

## 命令沙箱

Agent 在沙箱中运行 shell 命令，沙箱把写入限制在工作区内。在 Linux 上，沙箱使用 bubblewrap 或 Landlock。RHEL 8 内核没有 Landlock，服务器安装通常也没有 bubblewrap，因此归档在 `libexec/sandbox/bwrap` 中附带了静态构建的 bubblewrap。启动器把该目录追加到 `PATH` 末尾，因此主机上已安装的 `bwrap` 优先。

bubblewrap 需要非特权用户命名空间，RHEL 8 默认启用该功能。如果加固后的主机把 `user.max_user_namespaces` 设为 `0`，shell 命令会因沙箱不可用而失败。请让管理员调高该限制，或者选择**完全权限**模式，在不受限制的情况下运行命令。

## 文件和数据

| 路径 | 内容 |
|---|---|
| `dsh` | 启动器 |
| `libexec/dsh` | 包含 Node.js 和应用程序的可执行文件 |
| `libexec/dsh-rg` | 供搜索工具使用的 ripgrep |
| `libexec/sandbox/bwrap` | 供命令沙箱使用的静态 bubblewrap |
| `libexec/linux-x64/downloads.json` | 可选运行时下载的锁定来源 |
| `libexec/local-only/` | 仅限本地归档：启动器为每个 profile 加上的覆盖层，以及用于自定义 profile 的 `default.yml` |
| `browser-extension/` | 用于通过你自己的 Chrome 浏览的 Chrome 扩展 |
| `licenses/` | `THIRD_PARTY_NOTICES.md` 之外的附带组件许可证 |

会话、设置和凭据保存在 `~/.dsh` 中；设置了 `$DSH_HOME` 时保存在该目录中。可执行文件在首次使用原生模块时把它们解压到 `~/.cache/pkg`；当主目录以 `noexec` 方式挂载时，请把 `PKG_NATIVE_CACHE_PATH` 设为其他目录。卸载时删除解压目录；如果不再需要其中的数据，再删除 `~/.dsh` 和 `~/.cache/pkg`。

发往 DeepSeek 官方 API 的请求默认附带会话日志，显式反馈会通过 OpenTelemetry 上传会话。[CLI 参考](../../../apps/cli/reference/README.zh.md)说明了这两种上传以及关闭方式；`DSH_TELEMETRY_DISABLED=1` 会关闭 OpenTelemetry 上传。本地归档不进行这两种上传。

## 限制

- 仅支持 x86_64 主机。主机需要 glibc 2.28 以及 GCC 8 或更新版本的 libstdc++。
- 安装发行版未附带的插件需要 `PATH` 中有 `pnpm`。
- Office 转换工具会报告 LibreOffice Kit 不可用；Office skill（技能）使用主机上的 Python。
- 实验性插件“语音输入”需要 glibc 2.32，无法在 RHEL 8 上运行。
