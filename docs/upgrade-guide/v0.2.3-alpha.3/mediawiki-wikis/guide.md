---
kind: upgrade-guide
description: "The `mediawiki` row takes a `wikis` list instead of a top-level `apiUrl`, and both wiki tools take a required `wiki` argument."
---

# MediaWiki sites move into a `wikis` list

English | [中文](guide.zh.md)

## Change

In 0.2.3-alpha.3, the `mediawiki` row of the **Local wiki (MediaWiki)** bundle read one wiki whose `api.php` the top-level `apiUrl` named. The row failed to load until `apiUrl` was set, and a changed `timeoutMs`, `maxContentChars`, or `searchLimit` reloaded the plugin.

The next release reads a `wikis` list instead. Each entry has an `id`, an optional `description`, and an `apiUrl`; each wiki gets its own client. An empty or absent list loads, offers no wiki tools, and logs that once at info level. The list and every limit are edited on the row's settings page on the Plugins page and apply without a restart. A top-level `apiUrl` fails the load with `apiUrl belongs to an entry of wikis; list each wiki there with an id`.

`wiki_search` and `wiki_read` take a required `wiki`, one of the configured ids, and every `MediaWikiError` message names the wiki. Session logs written before the upgrade replay unchanged, but their wiki calls lack `wiki`, so the Web UI shows them with the generic tool title instead of the search or article title.

## Migration

1. Open `$DSH_HOME/profiles/<name>/cordis.patch.yml` and any `--patch` overlays that configure `- id: mediawiki`, and move `apiUrl` into one `wikis` entry with an `id`.

   Before:

   ```yaml
   - id: mediawiki
     config:
       apiUrl: http://wiki.intranet/w/api.php
       searchLimit: 5
   ```

   After:

   ```yaml
   - id: mediawiki
     config:
       wikis:
         - id: enwiki
           description: English Wikipedia mirror
           apiUrl: http://wiki.intranet/w/api.php
       searchLimit: 5
   ```

   Alternatively, delete the row's `config` and add the wiki on the row's settings page.
2. Update prompts, skills, or scripts that call `wiki_search` or `wiki_read` directly to pass `wiki` with the new id.
3. Confirm: the Plugins page row summary shows the expected number of wikis, and the system prompt lists each id under `pass the id of one as wiki:`.
