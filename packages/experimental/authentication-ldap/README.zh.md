---
description: "通过 LDAP 使用目录账号登录 Web UI，代替令牌链接；允许的用户可在插件页面编辑。"
kind: "package-bundle"
---

# @deepseek-ai/dsh-authentication-ldap

[English](README.md) | 中文

## 概述

让用户使用目录账号登录 `dsh web` UI，代替令牌链接。没有会话的浏览器打开应用时会被引导到登录页面；对于列出的用户，插件先用服务账号搜索，再以找到的条目绑定，从而在你的 LDAP 服务器上校验密码。目录设置和允许的用户列表可在插件页面编辑并立即生效。这个已发布的实验性包只有在显式挂载时才会启用。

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

`dsh` 安装将此包作为可选 bundle 一同提供，内置 profile 默认不启用它。它的 [`cordis.patch.yml`](cordis.patch.yml) 会插入 `authentication-ldap` 条目。

### 1. 配置目录

把条目的设置写入 `$DSH_HOME/profiles/<profile>/cordis.patch.yml`，其中 `dsh web` 的 `<profile>` 为 `web`。写在这个文件中的设置之后可以在插件页面编辑；通过 `--patch` 提供的设置不能。

```yaml
- id: authentication-ldap
  config:
    url: ldap://ldap.corp.example:389
    bindDn: cn=dsh-reader,ou=services,dc=corp,dc=example
    baseDn: ou=people,dc=corp,dc=example
    userFilter: (&(objectClass=inetOrgPerson)(uid={username}))
    allowedUsers: [alice, bob]
```

把服务账号的密码以引用名 `LDAP_BIND_PASSWORD` 保存到凭据存储（默认为 `$DSH_HOME/.credentials.yaml`），或在启动 dsh 的环境中设置它。对于 Active Directory，使用 `userFilter: (sAMAccountName={username})`。

### 2. 开启并测试

在插件页面打开 **LDAP 登录**。服务器会在令牌链接旁边输出 `dsh web (LDAP sign-in): <地址>/login`，没有会话时打开应用根路径会显示登录页面。在隐私窗口中用列出的账号登录以检查设置。

### 3. 移除令牌链接

只要令牌插件仍然开启，输出的令牌链接仍能让浏览器登录。确认 LDAP 登录可用后，在同一文件中加入以下条目并重启 dsh，即可关闭令牌链接：

```yaml
- id: authentication-token
  disabled: true
```

之后服务器只输出 LDAP 地址，令牌链接（包括 API 客户端使用的 `/connect`）不再可用。如果此时目录设置有误，就没有人能够登录；可以用一个重新启用令牌条目的补丁文件启动一次 dsh 来修复，即 `dsh web --patch restore.yml`，文件中写入 `- id: authentication-token` 和 `disabled: false`。

### 允许的用户与在线编辑

每个允许的用户都以所有者身份登录，拥有与令牌链接相同的权限，包括通过 Agent 运行命令和查看所有对话。只列出可以操作此服务器的人。

在插件页面打开 **LDAP 登录** 及其条目，可以编辑目录 URL、服务账号、搜索基准、用户过滤器、允许的用户、超时和 StartTLS。保存后对下一次登录生效。移除用户会拒绝该用户的下一次请求并关闭其已打开的连接；其浏览器会回到登录页面。用户名比较不区分大小写。

侧边栏显示**退出登录**和已登录的用户名；退出登录会清除该浏览器上的会话 Cookie。

### 安全说明

- 使用 `ldap://` URL 且 `startTls` 关闭时，密码会以未加密的形式在网络上传输。建议使用 `ldaps://`，或开启 `startTls`；内部证书颁发机构可以通过 `NODE_EXTRA_CA_CERTS` 环境变量加入信任。
- 不在 `allowedUsers` 中的用户名会在联系目录之前被拒绝，因此针对未列出账号的失败尝试不会计入目录的锁定策略。
- 登录失败时会在 `failureDelayMs` 之后才应答。多次失败后的锁定由目录负责。
- 会话 Cookie 为 `HttpOnly` 和 `SameSite=Strict`，使用保存在凭据存储中的密钥签名，有效期为 `cookieMaxAgeDays`。在目录中修改密码不会结束已有会话；移除用户会结束。

### 配置

| 字段 | 默认值 | 可在线编辑 | 含义 |
|---|---|---|---|
| `url` | 必填 | 是 | `ldap://host[:port]` 或 `ldaps://host[:port]` |
| `startTls` | `false` | 是 | 在发送任何密码之前用 StartTLS 升级 `ldap://` 连接 |
| `bindDn` | 必填 | 是 | 只读服务账号的可分辨名称 |
| `bindPasswordEnv` | `LDAP_BIND_PASSWORD` | 是 | 保存服务账号密码的凭据引用 |
| `baseDn` | 必填 | 是 | 用户条目的搜索基准 |
| `userFilter` | `(uid={username})` | 是 | 带括号的过滤器，含 `{username}` 占位符；用户名会被转义 |
| `allowedUsers` | `[]` | 是 | 允许登录的用户名 |
| `timeoutMs` | `10000` | 是 | 连接以及每个目录操作的时间预算 |
| `failureDelayMs` | `1000` | 否 | 应答失败登录之前的延迟 |
| `cookieMaxAgeDays` | `30` | 否 | 会话的绝对有效期（天） |

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现内部细节 — 点击展开</summary>

`apply` 从凭据存储加载会话签名密钥（首次使用时创建），并注册一个 ConnectionAuthentication 提供者、两个匿名 Web 服务器路由、仅所有者可用的 `GET /api/ldap.session` 路由、一个 `webserver/request` 监听器以及 `webserver/entry-url` 条目。

| 路由 | 行为 |
|---|---|
| `GET /login` | 按浏览器语言显示的登录页面；若浏览器的会话对应允许的用户，则重定向到 `./` |
| `POST /login` | 读取不超过 8 KiB 的 `application/x-www-form-urlencoded` 请求体并校验用户；成功时设置 Cookie 并重定向到 `./` |
| `POST /logout` | 清除 Cookie 并重定向到 `login?signed-out` |
| `GET /api/ldap.session` | `{ username }`；以其他方式登录的浏览器得到 `{ username: null }` |

当 `connection.admit` 应答 401 时，`webserver/request` 监听器会把不带查询参数的 `GET /` 或 `HEAD /` 重定向到 `login`，因此带令牌链接查询参数的请求仍会交给令牌插件。两个登录路由都是 `anonymous`，因此 Connection 的请求来源策略会检查它们的 Host 和 Origin；登录页面发送 `Referrer-Policy: same-origin`，因为 `no-referrer` 会让浏览器以 `Origin: null` 提交表单，而该策略会拒绝这样的请求。

登录时先把用户名规范为去除首尾空白的小写形式，并检查它是否在 `allowedUsers` 中。随后解析服务账号引用，并通过 ldapts 在一个新连接上运行 `verifyCredentials`：可选的 StartTLS，以 `bindDn` 进行简单绑定，在 `baseDn` 下以子树范围、大小上限 2 进行搜索（过滤器中的 `{username}` 占位符替换为按 RFC 4515 转义的用户名），再以找到的唯一条目进行简单绑定。空密码会在建立任何连接之前被拒绝，因为空密码的简单绑定是未认证绑定。没有条目、多于一个条目或密码错误都视为拒绝；服务账号被拒、引用没有值，或任何连接或协议故障都报告为不可用，记录日志并应答 503。

会话 Cookie 名为 `dsh-ldap-<authority 的 sha256>`，携带用户名、请求 authority 以及签发和到期时间，并用 HMAC-SHA-256 签名。提供者为每个允许的用户返回一个所有者 Peer。`settings/document-updated` 事件以及被移除用户的任何请求，都会释放不再列出的用户的 Peer，从而结束其 Remote 流。

| 文件 | 作用 |
|---|---|
| [`src/index.ts`](src/index.ts) | 插件入口：`Config`、路由、提供者、重定向和 Peer |
| [`src/directory.ts`](src/directory.ts) | 过滤器转义以及先搜索后绑定的校验 |
| [`src/session.ts`](src/session.ts) | 签名的会话 Cookie |
| [`src/login-page.ts`](src/login-page.ts) | 本地化的登录页面 |
| [`src/form.ts`](src/form.ts) | 有上限的表单请求体读取 |
| [`src/client/`](src/client/) | 侧边栏退出登录操作和插件页面表单 |

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

- [令牌认证](../../host/authentication-token/README.zh.md) — 本插件可以替代的令牌链接。
- [客户端连接](../../client/connection/README.zh.md) — ConnectionAuthentication 与请求来源策略。
- [设置](../../settings/settings/README.zh.md) — volatile 字段以及编辑它们的表单。
- [公开部署](../../../docs/user/guide/public-deployments.zh.md) — 在网络地址上提供 Web UI。

-----

<a id="model-experience"></a>
## 模型体验

### LDAP 登录

#### 模型可见内容

无。登录发生在浏览器和 Web 服务器中；`authentication-ldap` 插件不注册工具或系统提示词段落，也不写入 Session 事件，已登录用户的请求与令牌链接一样以所有者身份到达 Agent。

#### Token 影响

零。模型请求不会改变。

#### KV Cache 影响

无。请求前缀不会改变。

## 已知限制与待办事项

<a id="known-limitations-and-deferred-work"></a>

- 每个允许的用户都以唯一的所有者身份操作：对话、设置和插件是共享的，除了服务器日志中的登录记录外，不会记录是哪个用户发起了某一轮对话。
- 访问控制是用户名列表，不会查询 LDAP 组成员身份。
- 关闭令牌插件后，通过 `/connect` 交换令牌的 API 客户端无法连接。
- 只支持简单绑定，不支持 SASL 和 Kerberos。
- 在目录中修改密码或禁用账号，不会结束已有会话，直到会话过期或该用户从 `allowedUsers` 中移除。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作上下文 — 点击展开</summary>

`tests/fake-ldap.ts` 借助 ldapts 的 BER 编解码，通过真实 TCP 应答绑定、等值搜索和 StartTLS 拒绝，因此单元测试和 Loader 组合测试无需目录服务器即可运行。设置 `DSH_LDAP_E2E_URL` 后，`tests/openldap.e2e.ts` 会针对真实服务器运行；它要求存在密码为 `service-secret` 的 `cn=dsh,ou=services,dc=corp,dc=test` 和密码为 `alice-pass` 的 `uid=alice,ou=people,dc=corp,dc=test`，例如加载了这些条目、来自 Alpine `openldap` 与 `openldap-back-mdb` 软件包的 `slapd`。

</details>
