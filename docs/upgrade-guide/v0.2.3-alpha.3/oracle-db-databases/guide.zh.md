---
kind: upgrade-guide
description: "`oracle-db` 条目改为读取 `databases` 列表，不再读取顶层的 `connectString`、`user` 和 `passwordEnv`；两个 Oracle 工具都需要必填参数 `database`。"
---

# Oracle 数据库移入 `databases` 列表

[English](guide.md) | 中文

## 变更

在 0.2.3-alpha.3 中，**Oracle database (read-only)** bundle 的 `oracle-db` 条目连接由顶层 `connectString` 和 `user` 指定的一个数据库，密码位于 `passwordEnv`（默认 `ORACLE_PASSWORD`）名下。两者都设置之前，条目会加载失败。

下一个版本改为读取 `databases` 列表。每个条目包含 `id`、可选的 `description`、`connectString`、`user` 和必填的 `passwordEnv`；每个数据库各有一个会话池。列表为空或缺失时条目照常加载，不提供 Oracle 工具，并以 info 级别记录一次。列表和所有限制都在插件管理页该条目的设置页面中编辑，无需重启即可生效。顶层的 `connectString`、`user` 或 `passwordEnv` 会使加载失败，并报告 `<field> belongs to an entry of databases; list each database there with an id`。

`oracle_schema` 和 `oracle_query` 需要必填参数 `database`，取值为已配置的某个 id，每条 `OracleDbError` 消息都会指明数据库。升级前写入的 Session 日志照常重放，但其中的 Oracle 调用缺少 `database`，因此 Web UI 用通用工具标题而不是 SQL 或表标题显示它们。

## 迁移

1. 打开 `$DSH_HOME/profiles/<name>/cordis.patch.yml` 以及配置 `- id: oracle-db` 的所有 `--patch` 叠加层，把数据库字段移入一个带 `id` 的 `databases` 条目。显式设置 `passwordEnv`；旧默认值为 `ORACLE_PASSWORD`。

   修改前：

   ```yaml
   - id: oracle-db
     config:
       connectString: dbhost:1521/ORCLPDB1
       user: REPORTER
       queryTimeoutMs: 30000
   ```

   修改后：

   ```yaml
   - id: oracle-db
     config:
       databases:
         - id: hr
           description: Staff and departments
           connectString: dbhost:1521/ORCLPDB1
           user: REPORTER
           passwordEnv: ORACLE_PASSWORD
       queryTimeoutMs: 30000
   ```

   也可以删除该条目的 `config`，再在该条目的设置页面中添加数据库。
2. 更新直接调用 `oracle_query` 或 `oracle_schema` 的提示词、技能或脚本，传入带新 id 的 `database`。
3. 确认：插件管理页中该条目的摘要显示预期的数据库数量，系统提示词在 `pass the id of one as database:` 下列出每个 id。
