---
kind: upgrade-guide
description: "The web GUI, package metadata, and first-party language options ship in English only; the Chinese, Japanese, Spanish, French, German, Russian, and Portuguese copy is removed."
---

# Use the English-only web GUI and language options

## Change

The web GUI and every first-party package ship English only. The Chinese, Japanese, Spanish, French, German, Russian, and Portuguese dictionaries, the `locale/<language>.json` package metadata for those languages, and the Chinese plugin preview images are removed. Settings → General no longer has a Language row. A stored `locale.preference` such as `zh` or `ja` stays in `$DSH_HOME/cordis.patch.yml` but opens the GUI in English unless a client language pack registers that id.

These configuration values are no longer accepted, so a profile that sets them fails to load:

- `@deepseek-ai/dsh-timeline`: `language` values `zh-CN`, `ja`, `es`, `fr`, `de`, `ru`, and `pt`; `ui`, `chat`, and `en` remain.
- `@deepseek-ai/dsh-latest-reminder`: `language` values other than `en`.
- `@deepseek-ai/dsh-im-session-commands`: `locale: zh`; the default is now `en`.

Chinese slash-command spellings are no longer recognized. Speech recognition still accepts Chinese audio.

For plugin authors, `@deepseek-ai/dsh-client-locale/client` no longer exports `SETTINGS_NS`, `LanguageRowComponentProps`, `LanguageRowInjected`, `LanguageOptionRow`, or `LanguageRowState`, `LOCALE_IDS` is `['en']`, and first-party packages no longer export `zh`, `ja`, `es`, `fr`, `de`, `ru`, or `pt` dictionaries. `ctx.locale.register(ns, { en })` and the `addLanguage` language-pack API are unchanged.

## Migration

1. Delete `preference` under `locale` in `$DSH_HOME/cordis.patch.yml` if it names a language other than `en`, or keep it and install a client language pack that registers that id.
2. Remove the unsupported `language` and `locale` values listed above from `cordis.yml` and `cordis.patch.yml` rows of those plugins.
3. Replace Chinese slash commands in scripts and saved prompts with their English names, such as `/goal`, `/plan`, and `/compact`.
4. In client plugins, replace imports of the removed symbols and dictionaries: register only your `en` dictionary, and add other languages through `ctx.locale.addLanguage` and the per-locale `ctx.locale.register(ns, id, dictionary)` form.
5. Confirm with `dsh --profile web --dump-config`: it prints the composed tree without a configuration error, and the web GUI opens in English.
