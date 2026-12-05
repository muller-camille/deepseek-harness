---
kind: upgrade-guide
description: "`mediawiki` 条目改为读取 `wikis` 列表，不再读取顶层的 `apiUrl`；两个 wiki 工具都需要必填参数 `wiki`。"
---

# MediaWiki 站点移入 `wikis` 列表

[English](guide.md) | 中文

## 变更

在 0.2.3-alpha.3 中，**Local wiki (MediaWiki)** bundle 的 `mediawiki` 条目读取一个 wiki，其 `api.php` 由顶层 `apiUrl` 指定。设置 `apiUrl` 之前，条目会加载失败；修改 `timeoutMs`、`maxContentChars` 或 `searchLimit` 会重新加载插件。

下一个版本改为读取 `wikis` 列表。每个条目包含 `id`、可选的 `description` 和 `apiUrl`；每个 wiki 各有一个客户端。列表为空或缺失时条目照常加载，不提供 wiki 工具，并以 info 级别记录一次。列表和所有限制都在插件管理页该条目的设置页面中编辑，无需重启即可生效。顶层的 `apiUrl` 会使加载失败，并报告 `apiUrl belongs to an entry of wikis; list each wiki there with an id`。

`wiki_search` 和 `wiki_read` 需要必填参数 `wiki`，取值为已配置的某个 id，每条 `MediaWikiError` 消息都会指明 wiki。升级前写入的 Session 日志照常重放，但其中的 wiki 调用缺少 `wiki`，因此 Web UI 用通用工具标题而不是搜索或条目标题显示它们。

## 迁移

1. 打开 `$DSH_HOME/profiles/<name>/cordis.patch.yml` 以及配置 `- id: mediawiki` 的所有 `--patch` 叠加层，把 `apiUrl` 移入一个带 `id` 的 `wikis` 条目。

   修改前：

   ```yaml
   - id: mediawiki
     config:
       apiUrl: http://wiki.intranet/w/api.php
       searchLimit: 5
   ```

   修改后：

   ```yaml
   - id: mediawiki
     config:
       wikis:
         - id: enwiki
           description: English Wikipedia mirror
           apiUrl: http://wiki.intranet/w/api.php
       searchLimit: 5
   ```

   也可以删除该条目的 `config`，再在该条目的设置页面中添加 wiki。
2. 更新直接调用 `wiki_search` 或 `wiki_read` 的提示词、技能或脚本，传入带新 id 的 `wiki`。
3. 确认：插件管理页中该条目的摘要显示预期的 wiki 数量，系统提示词在 `pass the id of one as wiki:` 下列出每个 id。
