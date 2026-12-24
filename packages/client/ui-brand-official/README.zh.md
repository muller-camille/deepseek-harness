---
description: "Harness 侧栏品牌与空白首页的空标记。"
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-brand-official

[English](README.md) | 中文

## 概述

本包为 `official` 客户端构建提供 Harness 品牌：展开的侧栏显示纯文本名称 “Harness”，收起的轨道显示 H 字母标记。在所有构建配置下，它都让空白首页的标题不带标记。随附的 Web 与桌面组合默认加载本包。它不新增任何模型请求。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [进一步探索](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与延期工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

随附的 Web 与桌面组合已挂载本插件。它无需安装或启用，所在行也没有配置项。

### 选择 profile

`DSH_CLIENT_BUILD_PROFILE` 决定侧栏品牌。`official` 构建在展开的侧栏中显示名称 “Harness”，旁边没有标记；在收起的轨道中只显示 H 字母标记，因为在切换按钮的悬停图标出现之前，标记是那里唯一的品牌内容。其他取值保留外壳的回退内容，即鱼形标记和本地构建标签。在所有构建配置下，空白首页都显示不带标记的标题，因为本包以空标记占据 `conversation.hero.brand.mark`。`official` 构建还会通过 `DSH_CLIENT_TITLE` 把浏览器标签页标题设为 “Harness”，这一点不由本包负责。

### 替换品牌

拥有自身品牌的部署不加载本包，而是组合另一个占据侧栏 slot 与首屏标记 slot 的包。占据 slot 是唯一的组合途径；名称与字母标记不可配置。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现细节——点击展开</summary>

两个侧栏占位者作为一组感知声明的注册安装：嵌套的 `ctx.slots.inject()` 调用会等待侧栏声明，因此无论本行在声明方之前还是之后激活都能生效；声明撤销时两个占位者一起撤回，HMR 期间也不会出现新旧品牌混合。标记读取侧栏的 `placement` 属性，只在 `rail` 时绘制字母标记；`identity` 时不渲染任何内容，侧栏会隐藏空的标记位，使名称保持原位。名称渲染本包语言命名空间中的 `brand.name` 字符串，所有随附语言中都相同。首页标记占位者不渲染任何内容，首页会隐藏空的标记位，使标题保持居中。浏览器部分是 [`src/client/index.ts`](src/client/index.ts)；Node 部分是空的 Loader 位置。

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

当品牌界面不足以解答问题时，请阅读以下页面。它们从本包占据的 slot 一直讲到渲染它们的外壳。

- [ui-sidebar](../ui-sidebar/README.zh.md)——声明 `sidebar.brand.mark` 与 `sidebar.brand.name`，并渲染它们的回退内容。
- [ui-conversation](../ui-conversation/README.zh.md)——在首屏声明 `conversation.hero.brand.mark`。
- [Web 客户端架构](../../../docs/subsystems/web-client.zh.md)——浏览器插件行如何加载并注册 slot。

-----

<a id="model-experience"></a>
## 模型体验

无，本包只提供浏览器呈现，不会进入任何模型请求。

#### KV Cache 影响

无；本包既不组装也不发送提供商请求。

## 已知限制与延期工作

<a id="known-limitations-and-deferred-work"></a>


这些限制界定了品牌呈现的供给方式。它们是当前包约束，不是品牌设计对比或任务积压。

- **只有一组填充**——替代呈现属于占据相同 slot 的另一个 Cordis 包。
- **本地构建保留鱼形标记**——侧栏的本地构建回退内容仍绘制鱼形标记，因此 `local` 构建会在版本徽标旁显示它。
- **浏览器标题独立**——`DSH_CLIENT_TITLE` 在构建时选择标题文本，而非通过 UI slot。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者的工作上下文——点击展开</summary>

无。

</details>
