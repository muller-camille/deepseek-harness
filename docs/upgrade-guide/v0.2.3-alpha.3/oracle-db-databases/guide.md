---
kind: upgrade-guide
description: "The `oracle-db` row takes a `databases` list instead of top-level `connectString`, `user`, and `passwordEnv`, and both Oracle tools take a required `database` argument."
---

# Oracle databases move into a `databases` list

English | [中文](guide.zh.md)

## Change

In 0.2.3-alpha.3, the `oracle-db` row of the **Oracle database (read-only)** bundle connected to one database named by the top-level `connectString` and `user`, with its password under `passwordEnv` (default `ORACLE_PASSWORD`). The row failed to load until both were set.

The next release reads a `databases` list instead. Each entry has an `id`, an optional `description`, `connectString`, `user`, and a required `passwordEnv`; each database gets its own session pool. An empty or absent list loads, offers no Oracle tools, and logs that once at info level. The list and every limit are edited on the row's settings page on the Plugins page and apply without a restart. A top-level `connectString`, `user`, or `passwordEnv` fails the load with `<field> belongs to an entry of databases; list each database there with an id`.

`oracle_schema` and `oracle_query` take a required `database`, one of the configured ids, and every `OracleDbError` message names the database. Session logs written before the upgrade replay unchanged, but their Oracle calls lack `database`, so the Web UI shows them with the generic tool title instead of the SQL or table title.

## Migration

1. Open `$DSH_HOME/profiles/<name>/cordis.patch.yml` and any `--patch` overlays that configure `- id: oracle-db`, and move the database fields into one `databases` entry with an `id`. Set `passwordEnv` explicitly; the old default was `ORACLE_PASSWORD`.

   Before:

   ```yaml
   - id: oracle-db
     config:
       connectString: dbhost:1521/ORCLPDB1
       user: REPORTER
       queryTimeoutMs: 30000
   ```

   After:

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

   Alternatively, delete the row's `config` and add the database on the row's settings page.
2. Update prompts, skills, or scripts that call `oracle_query` or `oracle_schema` directly to pass `database` with the new id.
3. Confirm: the Plugins page row summary shows the expected number of databases, and the system prompt lists each id under `pass the id of one as database:`.
