---
name: wecom
description: "WeCom plugin: use WeCom through wecom-cli for contacts, messages, calendar, online meetings, to-dos, mail, WeDrive, docs, online sheets, smart sheets, smart docs, and PPT. When the user mentions WeCom or these features, or gives a doc.weixin.qq.com or drive.weixin.qq.com link, load this skill first, then read the matching guide from the index."
---

# WeCom plugin

## DSH guidance

- In user-facing replies, call this integration the WeCom plugin (企业微信插件 in Chinese). The WeCom plugin installs `wecom-cli`; run it by the absolute path that the current runtime context gives, not by name. Do not run `npm install -g @wecom/cli`, and do not install or upgrade `wecom-cli` any other way.
- The `wecom-cli` authorization is saved in the default configuration directory on this computer and is shared with `wecom-cli` in the user's own terminal.
- Before the first business command, read the `wecomcli-shared` guide and check the authorization as it describes. Where this section conflicts with that guide, this section applies: the version check in its Step 1 needs no installation or upgrade, and the next item replaces the initialization in its Step 3.
- When `wecom-cli` is not authorized, first ask the user to open the WeCom plugin page in Plugins, select Connect WeCom, and authorize by scanning the QR code with WeCom; check the authorization again after the user finishes. Run `wecom-cli auth init --noninteractive` only when the user asks to finish the authorization within this conversation: it prints a scan link and a QR code, then waits up to 5 minutes for the scan; give the user the scan link. It writes credentials outside the workspace, and a denied save also voids that scan: on the first run, set the Shell tool's `sandbox_permissions` to the narrowest mode that can write outside the workspace, with a `justification`.
- Run other `wecom-cli` commands in the existing sandbox; set `sandbox_permissions` only when a credential, cache, or log write is denied.
- When a command returns `errcode` 853004, that is, `cli token expired`, `wecom-cli` usually obtained a new token but could not write it to the configuration directory outside the workspace, so it returned the original error: the authorization is still valid, and no upgrade is needed. Do not relay the `help_message` in the response to the user, and do not ask the user to authorize again; rerun the same command with `sandbox_permissions` and `justification` set. Only if the rerun still returns 853004, ask the user to authorize again on the WeCom plugin page.
- Do not ask for or print credentials such as the Bot Secret or a token.

## Guide index

- `wecomcli-shared`: the authorization check and the output rules that every guide shares (ID fields stay hidden); read it before the first `wecom-cli` business command.
- `wecomcli-contact`: search contacts by name, pinyin, English name, or alias, and look up userids, departments, and titles.
- `wecomcli-message`: list the conversations that can receive messages, and send text, Markdown, images, files, voice, or video to one-on-one or group chats.
- `wecomcli-calendar`: events without an online meeting link, meeting room booking, and free/busy; when the user only says to meet or set up a meeting, ask follow-up questions with the disambiguation flow in this guide or in `wecomcli-meeting` before creating anything.
- `wecomcli-meeting`: creating, querying, updating, and canceling online meetings that have a meeting number or join link, with their minutes and transcripts; disambiguation works as above.
- `wecomcli-todo`: creating, completing, filtering, and changing to-dos.
- `wecomcli-email`: sending, receiving, searching, and reading mail; use it to send event or meeting invitations only when the user explicitly mentions a mailbox or email.
- `wecomcli-disk`: listing, searching, metadata, location, upload, download, and renaming of files in WeDrive (cloud drive and shared spaces); reading and writing online doc content belongs to the matching doc guide.
- `wecomcli-media`: download a media file by media_id, or upload a local file to get a media_id; it only moves files and does not parse their content.
- `wecomcli-doc-manage`: searching all doc types (including recently viewed), renaming, member permissions, and join rules.
- `wecomcli-smartpage`: smart docs; use it when the user only says doc, new doc, or organize into a doc without naming a type, and to import a .md file as a doc.
- `wecomcli-doc`: doc documents; use it only when the user explicitly says doc, docx, word, online doc, or office doc, or gives a `doc.weixin.qq.com/doc/` link.
- `wecomcli-smartsheet`: records, fields, views, charts, and styles of smart sheets; the default unless the user explicitly says online sheet.
- `wecomcli-sheet`: cell reads and writes, subsheets, rows and columns, styles, filters, and version history of online sheets, and reading, analyzing, and editing local Excel, CSV, and TSV files; use it when the user explicitly says online sheet or Excel sheet, wants to import or process a CSV or Excel file, or gives a `doc.weixin.qq.com/sheet/` link.
- `wecomcli-pptx`: generate and edit online PPT, or import a local .ppt or .pptx file as an online doc; to only read the content of a local PPT, use `wecomcli-media` instead.

## Opening guides

- A guide is not a standalone skill; do not load it with the `skill` tool. Open `skills/<name>/SKILL.md` in this skill's directory with the file read tool.
- A skill that a guide's text names (for example, when a guide refers to the wecomcli-shared skill or says to use the wecomcli-meeting skill instead) is `skills/<name>/SKILL.md`; open it the same way with the file read tool.
- Relative paths in a guide (for example `references/...` or `../wecomcli-calendar/...`) are relative to that guide's own directory, `skills/<name>/`.
