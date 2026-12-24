---
name: dingtalk
description: "DingTalk plugin: use DingTalk through dws for calendar and meeting rooms, to-dos, group chats and bots, contacts, docs, DingDrive, knowledge bases, AI tables, mail, AI Minutes, approvals, attendance, work logs, whiteboards, AI search, event listening, and more. When the user mentions DingTalk or these features, or gives a DingTalk link such as alidocs.dingtalk.com, load this skill first, then read the matching guide from the index."
---

# DingTalk plugin

## DSH guidance

- In user-facing replies, call this integration the DingTalk plugin (钉钉插件 in Chinese). The DingTalk plugin downloads `dws`; run it by the absolute path that the current runtime context gives, not by name. Do not install or upgrade `dws` with npm, the official install script, or `dws upgrade`, and do not run `dws skill setup` to install skills into an Agent directory.
- The `dws` sign-in is saved in `~/.dws` and the system keychain on this computer and is shared with `dws` in the user's own terminal. Do not run `dws auth logout` unless the user asks.
- Where this section conflicts with a guide, this section applies.
- Check the sign-in state only with `dws auth status --readonly --format json`, including when a guide asks you to run `dws auth status`. A check without `--readonly` writes `~/.dws`; when the file sandbox denies that write, it reports a signed-in user as not signed in, so its result cannot be relied on.
- Only when that check returns `authenticated: false`, or a command explicitly reports that the sign-in is no longer valid, ask the user to open the DingTalk plugin page in Plugins, select Connect DingTalk, and complete the authorization; continue after the user finishes. Run `dws auth login --no-browser` only when the user asks to finish signing in within this conversation: it prints an authorization link on stderr, then waits up to 6 minutes; give the user the complete link. The authorization callback address is `127.0.0.1`, so the user must open the link in a browser on this computer. It writes credentials outside the workspace, and a denied save also voids that authorization: on the first run, set the Shell tool's `sandbox_permissions` to the narrowest mode that can write outside the workspace, with a `justification`.
- Run other `dws` commands in the existing sandbox first. Every command that accesses DingTalk data writes a lock file under `~/.dws`: when a command fails because it cannot open the lock file, or cannot write credentials, caches, or logs, the file sandbox denied the write; the user is still signed in. Do not ask the user to connect again; rerun the same command with `sandbox_permissions` and `justification` set. After one such denial in this conversation, set them on the first run of every later command that accesses DingTalk data.
- When sign-in or a command reports that the organization has not turned on CLI data access, tell the user that an organization admin must turn on CLI access in the DingTalk developer console, or that the user can request it on the authorization page.
- Do not ask for or print credentials such as a token, refresh token, or Client Secret.

## Guide index

- `dingtalk-shared`: the global execution contract and cross-product navigation; read it first for DingTalk in general, cross-product orchestration, deciding a link's type, or unclear product boundaries.
- `dingtalk-calendar`: events, meeting rooms, free/busy, and attendees; starting a video meeting and in-meeting controls belong to `dingtalk-misc`.
- `dingtalk-todo`: creating, assigning, completing, and querying to-dos, and recurring to-dos.
- `dingtalk-chat`: sending, receiving, and searching group chats and messages, creating and managing groups, bots and Webhooks, group files, and streaming AI cards.
- `dingtalk-contact`: exact contact lookups: details, departments, and titles by userId, and finding a user by a complete phone number; finding people by an approximate name belongs to `dingtalk-aisearch`.
- `dingtalk-aisearch`: AI search: finding people by meaning, and searching across sources by topic or activity.
- `dingtalk-doc`: finding, reading, and writing DingTalk online docs, with blocks, comments, attachments, import and export, versions, templates, permissions, and sharing.
- `dingtalk-drive`: files in DingDrive and doc spaces: finding, recent docs, upload and download, moving, renaming, deleting, permissions, and syncing with a local folder.
- `dingtalk-wiki`: knowledge bases and spaces: creating, finding, members, organizing nodes within a knowledge base, and activity.
- `dingtalk-aitable`: AI tables (multidimensional tables): creating tables, records and fields, views, filtering, sorting and formulas, natural-language data questions and SQL queries, import and export, dashboards and charts, and data sync.
- `dingtalk-mail`: sending, receiving, searching, replying to, and forwarding DingTalk mail, and attachments.
- `dingtalk-minutes`: AI Minutes: summaries, verbatim transcripts, minutes templates, action items, recordings, the built-in mind map of AI Minutes, and sharing permissions; standalone mind map files belong to `dingtalk-misc`.
- `dingtalk-event`: long-connection listening for events such as personal messages, approvals, call invitations, to-dos, calendar events, AI Minutes, AI tables, docs, and interactive cards, and sending third-party events of internal enterprise apps.
- `dingtalk-aicard`: creating, editing, and validating DingTalk AI card (A2UI) JSON offline.
- `dingtalk-tag`: creating, querying, changing, publishing, and deleting digital employees.
- `dingtalk-misc`: less frequently used products: approvals, smart contracts, attendance, live streaming, DING messages, the open platform, Agoal goals, work logs and weekly reports, spreadsheets, whiteboards, standalone mind maps, the skill marketplace, Organization Brain, Markdown and HTML files, behavior authorization, multi-organization profiles, corporate fitness and health, and AI outbound voice calls.

## Opening guides

- A guide is not a standalone skill; do not load it with the `skill` tool. Open `guides/<name>/SKILL.md` in this skill's directory with the file read tool.
- A skill that a guide's text names (for example, when a guide says to go through dingtalk-misc or to read dingtalk-shared first) is `guides/<name>/SKILL.md`; open it the same way with the file read tool.
- Relative paths in a guide (for example `references/...` or `../dingtalk-shared/SKILL.md`) are relative to that guide's own directory, `guides/<name>/`. Its scripts (for example `scripts/calendar_today_agenda.py`) are in that directory as well; run a script by its full path.
