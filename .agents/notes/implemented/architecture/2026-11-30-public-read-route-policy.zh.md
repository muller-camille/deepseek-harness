# Agent Note: 用于匿名共享读取的 `public` 路由策略

Status: implemented

[English](2026-11-30-public-read-route-policy.md) | 中文

## 问题

[只读分享链接](../../../../packages/experimental/share-links/README.zh.md)在 `/share/<id>/` 向没有 Web UI 凭据的人提供对话、文件或文件夹。[浏览器信任边界](2026-07-28-api-browser-trust-boundary.zh.md)对匿名路由与认证路由同样执行 Origin 和 `Sec-Fetch-Site` 检查。有两类正当的分享读取无法通过这些检查：在其他网站页面上点击链接时，HTTPS 和回环地址上的请求会携带 `Sec-Fetch-Site: cross-site`；而运行在不含 `allow-same-origin` 的 CSP 沙箱中的分享页面，其每个请求都携带 `Origin: null`。分享网站的模块脚本、字体和 `fetch` 调用，以及对话页面的实时轮询，都属于这类请求。如果改为以 Web UI 自身的源提供分享页面，分享的脚本就能读取所有者的 Cookie 并调用 `/api`。

## 决策

`WebAuthPolicy` 新增第四个取值 `public`。Web 服务器对它的处理与 `anonymous` 相同：不要求凭据，且无人决策时放行请求。Connection 的 `webserver/authorize` 监听器对 GET 和 HEAD 以外的 `public` 请求执行完整的请求来源策略；对 `public` 的 GET 和 HEAD 请求只执行防御 DNS 重绑定的 Host 检查，此时 `isTrustedApiRequest` 接收 `markers: 'ignore'`。

share-links 插件把它的 `/share` 前缀路由注册为 `public`，并为每个应答设置不含 `allow-same-origin` 的 `Content-Security-Policy: sandbox`。因此分享的文档以不透明源运行：它们无法读取 Web UI 的 Cookie 或存储，它们对 `/api` 的请求携带 `Origin: null`，仍会被 `/api` 的 `required` 策略拒绝。分享应答带有 `Access-Control-Allow-Origin: *`，因此沙箱化的分享页面可以读取所属分享中的文件。

## 曾考虑的替代方案

- **保留 `anonymous`，并以 Web UI 的源提供分享。** 这样分享的 HTML 和对话记录渲染器会在能访问所有者 Cookie 和 `/api` 的环境中运行；渲染或净化中的任何疏漏都会把所有者的会话交给查看者。
- **为分享使用第二个监听器。** 独立端口能给分享独立的源，但每个需要分享链接的部署都要额外配置绑定地址、TLS 材料、Host 信任和防火墙。
- **在 Connection 之前注册分享专用的准入监听器。** 插件将不得不在无法访问 Connection 的 `trustedHosts` 的情况下重新实现 Host 检查，并且一个请求的来源策略将由两个监听器决定。
- **对所有匿名路由放宽标记检查。** 配对等匿名 POST 路由依赖跨站检查来防御请求伪造。

## 后果

任何知道 URL 的页面都能读取 `public` 路由的 GET 和 HEAD 应答，这只适用于本就面向所有持有链接者的内容；这类路由要像分享 id 那样自带不可猜测的访问凭证，并且 GET 不得产生副作用。分享网站可以使用模块脚本、获取数据，也可以从其他网站打开链接，而它们的脚本始终处于 Web UI 的源之外。Connection 的来源策略因此有一个有文档说明的例外，它由路由策略而不是请求路径决定。
