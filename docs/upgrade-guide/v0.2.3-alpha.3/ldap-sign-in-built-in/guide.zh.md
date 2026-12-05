---
kind: upgrade-guide
description: "LDAP 登录可选 bundle 已移除；Web 组合以 `@deepseek-ai/dsh-host-authentication-ldap` 挂载它，在 `enabled: true` 或设置开启前保持关闭。"
---

# LDAP 登录内置于 Web UI

[English](guide.md) | 中文

## 变更

在 0.2.3-alpha.3 中，在插件管理页开启 LDAP 登录会把 `@deepseek-ai/dsh-authentication-ldap` 追加到 `$DSH_HOME/profiles/<name>/package.json` 的 `dsh.profile.bundles`。该 bundle 插入 `authentication-ldap` 条目，该条目要求 `url`、`bindDn` 和 `baseDn`，只要挂载就管理 Web 访问；其设置在插件管理页编辑。

下一个版本把包重命名为 `@deepseek-ai/dsh-host-authentication-ldap` 并移除该 bundle。`@deepseek-ai/dsh-web-app` 在除 `desktop` 以外的每个 profile 中插入 `authentication-ldap` 条目，并新增默认为 `false` 的 volatile 字段 `enabled`。该字段为 false 时，条目不改变 Web 访问的任何行为。包括服务账号密码在内的设置移到“设置 → LDAP 登录”。缺少 `url`、`bindDn` 和 `baseDn` 时设置 `enabled: true` 会被拒绝。

加载 profile 时会从其 `dsh.profile.bundles` 中移除 `@deepseek-ai/dsh-authentication-ldap` 并重写 `package.json`。`cordis.patch.yml` 中已有的 `- id: authentication-ldap` 覆盖仍会作用于新条目，但其 `config` 会替换条目的整个配置，因此没有 `enabled: true` 的覆盖会让登录保持关闭。profile 补丁或 `--patch` 叠加层若插入自己的 `authentication-ldap` 条目，会替换内置条目；当该条目指定旧包名时，它会加载失败，LDAP 登录（包括其设置区块）随之缺失。指定旧包名的覆盖不再与该条目匹配，会因 `name mismatch` 警告被跳过，其设置不会生效。

## 迁移

1. 启动升级后的 profile 之前，打开 `$DSH_HOME/profiles/<name>/cordis.patch.yml` 和所有 `--patch` 叠加层。把带 `id: authentication-ldap` 的 `- insert:` 项替换为保留其 `config` 的 `- id: authentication-ldap` 覆盖，并从覆盖中删除 `name: '@deepseek-ai/dsh-authentication-ldap'`。
2. 如果之前开启了 LDAP 登录，在该覆盖的 `config` 中加入 `enabled: true`。当 `authentication-token` 设置了 `disabled: true` 时这一点尤其重要：缺少它，就没有人能够登录。

   修改前：

   ```yaml
   - id: authentication-ldap
     config:
       url: ldap://ldap.corp.example:389
       bindDn: cn=dsh-reader,ou=services,dc=corp,dc=example
       baseDn: ou=people,dc=corp,dc=example
       allowedUsers: [alice, bob]
   ```

   修改后：

   ```yaml
   - id: authentication-ldap
     config:
       enabled: true
       url: ldap://ldap.corp.example:389
       bindDn: cn=dsh-reader,ou=services,dc=corp,dc=example
       baseDn: ou=people,dc=corp,dc=example
       allowedUsers: [alice, bob]
   ```

   也可以在令牌链接仍开启时启动，再打开“设置 → LDAP 登录 → 启用 LDAP 登录”。
3. 如需从 profile 中移除 LDAP 登录及其设置区块，使用 `- id: authentication-ldap` 加 `disabled: true`；这会停用内置条目。如需保留但保持关闭，不要设置 `enabled`。
4. 用每个受影响的 profile 启动一次 `dsh`，以自动移除已退役的 bundle 选择。由其他工具写入的 profile 目录必须自行从 `dsh.profile.bundles` 中删除该项。
5. 确认：`dsh.profile.bundles` 不再列出旧 bundle，设置中显示状态符合预期的 LDAP 登录；登录开启时，在隐私窗口中打开 Web UI 根路径会显示登录页面。
