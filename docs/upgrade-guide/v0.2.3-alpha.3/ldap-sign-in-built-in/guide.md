---
kind: upgrade-guide
description: "The LDAP sign-in optional bundle is removed; the Web composition mounts it as `@deepseek-ai/dsh-host-authentication-ldap`, off until `enabled: true` or Settings switches it on."
---

# LDAP sign-in is built into the Web UI

English | [中文](guide.zh.md)

## Change

In 0.2.3-alpha.3, switching on LDAP sign-in in the Plugins page appended `@deepseek-ai/dsh-authentication-ldap` to `dsh.profile.bundles` in `$DSH_HOME/profiles/<name>/package.json`. That bundle inserted the `authentication-ldap` row, which required `url`, `bindDn`, and `baseDn` and governed Web access whenever it was mounted; its settings were edited on the Plugins page.

The next release renames the package to `@deepseek-ai/dsh-host-authentication-ldap` and removes the bundle. `@deepseek-ai/dsh-web-app` inserts the `authentication-ldap` row in every profile except `desktop`, with a new volatile `enabled` field that defaults to `false`. While it is false, the row changes nothing about Web access. The settings, including the service account's password, move to Settings → LDAP sign-in. Setting `enabled: true` without `url`, `bindDn`, and `baseDn` is refused.

Loading a profile removes `@deepseek-ai/dsh-authentication-ldap` from its `dsh.profile.bundles` and rewrites `package.json`. An existing `- id: authentication-ldap` override in `cordis.patch.yml` keeps applying to the new row, but its `config` replaces the row's whole configuration, so an override without `enabled: true` leaves sign-in off. A profile patch or `--patch` overlay that inserts its own `authentication-ldap` row replaces the shipped row; when that row names the old package, it fails to load, and LDAP sign-in, Settings section included, is missing. An override that names the old package no longer matches the row and is skipped with a `name mismatch` warning, so its settings do not apply.

## Migration

1. Before starting the upgraded profile, open `$DSH_HOME/profiles/<name>/cordis.patch.yml` and any `--patch` overlays. Replace any `- insert:` item with `id: authentication-ldap` by an `- id: authentication-ldap` override that keeps its `config`, and delete `name: '@deepseek-ai/dsh-authentication-ldap'` from overrides.
2. If LDAP sign-in was on, add `enabled: true` to that override's `config`. This matters most when `authentication-token` has `disabled: true`: without it, nobody can sign in.

   Before:

   ```yaml
   - id: authentication-ldap
     config:
       url: ldap://ldap.corp.example:389
       bindDn: cn=dsh-reader,ou=services,dc=corp,dc=example
       baseDn: ou=people,dc=corp,dc=example
       allowedUsers: [alice, bob]
   ```

   After:

   ```yaml
   - id: authentication-ldap
     config:
       enabled: true
       url: ldap://ldap.corp.example:389
       bindDn: cn=dsh-reader,ou=services,dc=corp,dc=example
       baseDn: ou=people,dc=corp,dc=example
       allowedUsers: [alice, bob]
   ```

   Alternatively, start with the token link still on and turn on Settings → LDAP sign-in → Enable LDAP sign-in.
3. To remove LDAP sign-in and its Settings section from a profile, use `- id: authentication-ldap` with `disabled: true`; this disables the shipped row. To keep it present but off, leave `enabled` unset.
4. Start `dsh` once with each affected profile to remove the retired bundle selection automatically. A profile directory that another tool writes must drop the entry from `dsh.profile.bundles` itself.
5. Confirm: `dsh.profile.bundles` no longer lists the old bundle, Settings shows LDAP sign-in with the expected state, and with sign-in on, opening the Web UI root in a private window shows the sign-in page.
