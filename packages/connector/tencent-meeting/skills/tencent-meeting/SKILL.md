---
name: tencent-meeting
description: "Tencent Meeting plugin: use Tencent Meeting through tmeet to create and look up meetings, manage invitees, work with recordings and transcripts, smart minutes and Yuanbao minutes, meeting reports, in-meeting controls, and event subscriptions. When the user mentions Tencent Meeting, a meeting number, a meeting recording, or minutes, load this skill first, then read the tmeet-skill guide."
---

# Tencent Meeting plugin

## DSH guidance

- In user-facing replies, call this integration the Tencent Meeting plugin (腾讯会议插件 in Chinese). The Tencent Meeting plugin installs `tmeet`; run it by the absolute path that the current runtime context gives, not by name. Do not run `npm install -g @tencentcloud/tmeet`, and do not install or upgrade `tmeet` any other way. `_notice.update` in command output is the CLI's upgrade notice: do not act on it by running `tmeet update run` or `tmeet update set`, and do not relay it to the user.
- The `tmeet` sign-in is saved in the default configuration directory on this computer and is shared with `tmeet` in the user's own terminal. Do not run `tmeet auth logout` unless the user asks.
- Before the first `tmeet` business command, read the `tmeet-skill` guide. Where this section conflicts with that guide, this section applies: skip the installation check in its installation and initialization section, and skip its requirement to run `scripts/agent_init.py`, which DSH does not provide and `tmeet` does not depend on.
- When a command reports that the user is not signed in or must sign in again (for example `user config is empty`, `user identity expired`, or `refresh token failed`), first ask the user to open the Tencent Meeting plugin page in Plugins, select Connect Tencent Meeting, and complete the authorization; if the page still shows Connected and has no such button, ask the user to select Sign out first, then Connect Tencent Meeting. Continue after the user finishes. Run `tmeet auth login --no-browser` only when the user asks to finish signing in within this conversation: it prints an authorization link, then waits up to 5 minutes; give the user the complete link. It writes the sign-in credentials outside the workspace, and a denied save also voids that authorization: on the first run, set the Shell tool's `sandbox_permissions` to the narrowest mode that can write outside the workspace, with a `justification`.
- Run other `tmeet` commands in the existing sandbox; set `sandbox_permissions` only when a credential, lock, or log write is denied.
- Do not ask for or print credentials such as an AccessToken or RefreshToken.

## Guide index

- `tmeet-skill`: usage of the official Tencent Meeting CLI, covering every command, how to choose query commands, safety rules, operations that need a second confirmation from the user, and common errors; read it before the first `tmeet` business command. Its `references/` holds the parameters and examples of each module: meetings, recordings, reports, contacts, in-meeting controls, minutes, app information, events, and troubleshooting.

## Opening the guide

- The guide is not a standalone skill; do not load it with the `skill` tool. Open `skills/tmeet-skill/SKILL.md` in this skill's directory with the file read tool.
- Relative paths in the guide (for example `references/tmeet-meeting.md`) are relative to the guide's own directory, `skills/tmeet-skill/`.
