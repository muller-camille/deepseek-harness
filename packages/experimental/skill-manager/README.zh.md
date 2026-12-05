---
description: "在 Web 与 Desktop 的侧边栏中添加“技能”页面，列出所有已解析的 skill，并创建、编辑和删除用户自己的 skill。"
kind: "package-bundle"
---

# @deepseek-ai/dsh-skill-manager

[English](README.md) | 中文

## 概述

开启“技能页面”后，Web 或 Desktop 的侧边栏会多出**技能**入口。页面列出 skill（技能）注册表解析出的所有 skill，标明每个 skill 的来源和可以调用它的一方，并支持搜索。它在用户 skill 文件夹 `$DSH_HOME/skills` 中创建、编辑和删除 skill；文件系统 skill 提供方本来就读取这个文件夹，所以保存的 skill 会通过现有的 skill 目录到达新的和正在进行的对话。来自项目、共享文件夹和插件的 skill 保持只读。随附的 profile 默认不启用这个 bundle。

## 目录

- [使用本包](#use-this-package)
- [实现原理](#understand-the-implementation)
- [延伸阅读](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与后续工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

### 安装到 profile

打开**插件**，在**实验性插件**下开启**技能页面**。也可以把 `@deepseek-ai/dsh-skill-manager` 加入目标 [profile](../../boot/app-boot/README.zh.md#profiles) 的 `package.json` 中的 `dsh.profile.bundles`，或者在 profile 补丁中插入它的行：

```yaml
- insert:
    - id: skill-manager
      name: '@deepseek-ai/dsh-skill-manager'
      # Optional; the default is $DSH_HOME/skills. Set it only when the filesystem skill provider reads user skills
      # from another folder.
      # config:
      #   root: ~/my-dsh-home/skills
```

这一行需要 [skill 注册表](../../skill/skill/README.zh.md)和工作目录，base bundle 提供这两者。只有当某个[文件系统 skill 提供方](../../skill/skill-filesystem/README.zh.md)读取受管根目录时，保存的 skill 才会出现在列表和对话中；base bundle 组合一个以 `$DSH_HOME/skills` 为用户根目录的提供方，在 Web 和 Desktop 中每个 agent preset 组合自己的提供方。

### 你会得到什么

侧边栏的**技能**入口在主栏中打开页面。不能调用 `skillManager/listSkills` 的 Peer 既看不到入口，也看不到页面。**你的技能**列出文件为 `<root>/<name>/SKILL.md` 的 skill，并显示根目录；**其他技能**以只读方式列出其余所有已解析的 skill，附带来源（例如**项目**、**内置**或**插件**）和文件路径。每一行显示 skill 的名称和描述；用户可以调用时显示 `/name` 标签，模型可以加载时显示**模型**标签；两者都不能调用的 skill 会被标出。搜索框按名称和来源模糊匹配，按描述、使用时机和路径做子串匹配。注册表报告部分 skill 来源无法读取时，会有提示说明列表可能不完整。

**新建技能**打开一个表单，包含名称、描述、使用时机、指令和两个开关：用户能否用 `/name` 调用这个 skill，以及模型能否加载它。名称只能使用小写字母、数字和单个连字符；已列出的 skill 正在使用的名称在保存前就会被拒绝。**编辑**读取当前文件，并保持名称不变，因为名称就是 skill 文件夹的名称。表单读取文件之后文件又发生变化时，保存会被拒绝；这时**重新加载**会显示当前文件。**删除**会先请求确认，然后删除 skill 的整个文件夹。如果没有文件系统提供方读取根目录，导致 skill 列表不显示保存的 skill，页面会在提示中给出保存的路径。

列表会跟随变化：在这里保存或删除，以及文件系统提供方观察到的文件变化，都会更新已打开的页面。

-----

<a id="understand-the-implementation"></a>
## 实现原理

<details>
<summary>实现细节 — 点击展开</summary>

bundle 补丁插入 `skill-manager` 行。Host 入口提供 `skillManager` 服务和 Remote；浏览器入口挂载生成的 Remote，并在 `remote.skillManager` 存在且 Peer 可以调用 `skillManager/listSkills` 期间，把页面以键 `skills` 注册到 `main`，把入口以顺序 30 注册到 `sidebar.panellist`。

`listSkills()` 在默认 agent preset 的作用域中为 `ctx.workingDirectory.defaultDirectory` 读取 `ctx.skills.snapshot()`，这正是新对话读取的目录；没有 `agentPresets` 服务时读取全局层。当 skill 文件的真实路径是 `<root>/<name>/SKILL.md` 时把它标记为可编辑。`watchSkills()` 在订阅时以及每次 `skills/change` 之后推送列表。`readSkill(name)` 返回可编辑 skill 的字段和一个修订号，即其文件文本的 SHA-256 摘要。`saveSkill(draft, revision?)` 在没有修订号时创建文件夹和文件，并拒绝注册表已列出的名称或已存在的文件夹；带修订号时，只有文件仍是这个修订号才会重写文件，并保留表单不编辑的 frontmatter 键。`removeSkill(name)` 删除可编辑 skill 的文件夹。写入逐个执行，每次文件写入都是原子的。

每次写入之后，服务调用它向注册表注册的一个空提供方的失效控制，于是下一次读取目录时会重新扫描提供方，`skills/change` 也会到达每个监听方；然后服务发出 `skill-manager/changed`。拒绝以 `RemoteError` 代码表示：带草稿问题的 `skill-manager/invalid`、`skill-manager/name-taken`、`skill-manager/conflict`、`skill-manager/not-editable`，以及带操作名的 `skill-manager/failed`。

| 部分 | 源码 |
|---|---|
| bundle 补丁 | [cordis.patch.yml](cordis.patch.yml) |
| Host 服务 | [src/index.ts](src/index.ts) |
| 草稿规则与文件文本 | [src/draft.ts](src/draft.ts)、[src/skill-file.ts](src/skill-file.ts) |
| 浏览器页面 | [src/client/](src/client/) |
| 测试 | [tests/](tests/) |

</details>

-----

<a id="further-exploration"></a>
## 延伸阅读

- [skill 注册表](../../skill/skill/README.zh.md)——提供方优先级、调用控制和目录失效。
- [文件系统 skill 提供方](../../skill/skill-filesystem/README.zh.md)——skill 文件格式、根目录及其优先级。
- [skill 工具](../../skill/tool-skill/README.zh.md)——目录和已加载的 skill 如何到达模型。

-----

<a id="model-experience"></a>
## 模型体验

间接影响来自 [skill 工具](../../skill/tool-skill/README.zh.md#model-experience)：它把注册表解析出的每个可由模型调用的 skill 列入对话的 skill 目录，并在请求时加载其指令；页面本身不增加模型输入。

#### KV Cache 效果

页面不增加模型上下文。创建、编辑或删除 skill 会改变注册表的目录，于是正在进行的对话会按 skill 工具的说明追加一份替换目录，此前可复用的 token 保持不变。

## 已知限制与后续工作

<a id="known-limitations-and-deferred-work"></a>

- 只有文件为 `<root>/<name>/SKILL.md` 的 skill 可以编辑。平铺的 `<name>.md` 文件、文件夹名称与 skill 名称不同的文件夹，以及通过符号链接到达的文件夹，都以只读方式列出。
- 受管根目录中的 skill 如果被同名的项目 skill 覆盖，就不会被列出，因此在这里既不能编辑也不能删除，它的名称也无法再次创建。
- `root` 必须是文件系统 skill 提供方读取的用户根目录。否则保存会成功，但列表不显示保存的 skill，页面会报告保存的路径。
- skill 不能改名；请用新名称创建 skill，再删除旧的。
- 列表只为 Host 的默认工作目录解析项目 skill；不显示其他工作区的项目 skill。
- 文件系统 skill 提供方会去掉指令首尾的空白，所以开头和结尾的空行不会保留。

-----

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作上下文 — 点击展开</summary>

无。

</details>
