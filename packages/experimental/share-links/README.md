---
description: "Share a live, read-only link to a conversation, a file, or a folder from the user's own dsh Web server, without a Web UI login for viewers."
kind: "package-bundle"
---

# @deepseek-ai/dsh-share-links

English | [中文](README.zh.md)

## Summary

Share a live, read-only link to a conversation, a file, or a folder, such as a generated website or chart, from your own `dsh web` server. Anyone who can reach the server with the link reads the shared item without signing in to the Web UI, and nothing else. A conversation page shows new messages as they arrive, and file and folder pages serve the current files. A link works until you stop sharing it, and only that server answers its pages. This published experimental package activates only when explicitly mounted.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

The `dsh` installation ships this package as an optional bundle that shipped profiles leave off. Switch on **Read-only share links** on the Web UI's Plugins page; its [`cordis.patch.yml`](cordis.patch.yml) inserts the `share-links` entry.

### Share a conversation, file, or folder

Choose **Share read-only link** from one of these menus:

- the conversation's **More actions** menu in its header, or the conversation's context menu in the sidebar;
- the context menu of a file or folder in **Workspace files**, of a file reference in the chat, or of a file preview's path.

The dialog shows the link with **Copy link** and **Open**. Sharing the same conversation, file, or folder again shows the same link. **Stop sharing** revokes it; the next request for any of its pages answers 404. **All shared links** lists every active link with its own **Copy link** and **Stop sharing**.

### What a viewer sees

| Shared item | Page |
|---|---|
| Conversation | The transcript that **Copy Session as Markdown** produces, rendered as a page: user messages, final replies, and each turn's earlier assistant messages and tool calls in a collapsed section; reasoning, system messages, and injected context are omitted. The page checks for new messages every `liveRefreshMs` and follows the end of the page when the viewer is already there. |
| Folder | The folder's `index.html` when it has one, so a generated website opens as a site; otherwise a listing of its files and folders. Every file inside the folder opens by its relative path, and the site's own scripts, styles, and data files load. |
| File | The file itself, in the browser's own viewer for HTML, images, SVG, PDF, audio, and video. A Markdown file up to `maxRenderedMarkdownBytes` renders as a page; add `?raw` to the link for its source. Other text files, including source code, display as plain text. |

Files and folders are read on every request, so later edits appear when the viewer reloads. Hidden files and folders, whose names start with `.`, are neither listed nor served, and a symbolic link is followed only while it stays inside the shared folder.

### Who can open a link

The link names the address the sharing browser used to open dsh, such as `http://192.0.2.10:3080/share/<id>/`. A viewer needs a browser that reaches that address, and the Web server accepts only Host names it trusts: loopback names, its bind address, and the `trustedHosts` of `client-connection`. To share with colleagues, serve dsh on an address they can reach, as [Public deployments](../../../docs/user/guide/public-deployments.md) describes, open dsh at that address, and copy the link from there. A link copied from `http://127.0.0.1:3080` works only on the same machine.

Anyone who has a link can read what it shares, so send links only to the people meant to read them. Without TLS on the Web server, links and pages cross the network unencrypted.

### What a shared page cannot do

Every page is served in a browser sandbox without the Web UI's origin. A shared website's scripts run, but they cannot read the Web UI's cookies or storage, and their requests to the Web UI's API are refused. A link grants only reads of the shared item: the API that creates, lists, and revokes links answers only the signed-in owner.

### Configuration

| Field | Default | Meaning |
|---|---|---|
| `liveRefreshMs` | `3000` | Delay, at least 500 ms, between an open conversation page's checks for new messages |
| `maxListingEntries` | `1000` | Most entries one folder listing shows; the listing names how many it left out |
| `maxRenderedMarkdownBytes` | `4194304` | Largest Markdown file rendered as a page; a larger one is served as plain text |

Set them in `$DSH_HOME/profiles/<profile>/cordis.patch.yml`, where `<profile>` is `web` for `dsh web`:

```yaml
- id: share-links
  config:
    liveRefreshMs: 5000
```

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

`apply` opens the `share_links` storage domain, version 1, whose `links` table maps a share id to its record, then registers three exact owner routes on the Connection's `/api` channel and one `/share` prefix route on the Web server. Disposing the plugin removes the routes and closes the domain; the records stay in storage, so links work again after a restart.

| Route | Access | Behavior |
|---|---|---|
| `GET /api/share.list` | Owner Peer | Every active link, newest first |
| `POST /api/share.create` | Owner Peer | `{ target: 'session', sessionId }` or `{ target: 'path', sessionId, path }`; returns the existing link to the same conversation or resolved path, or a new one |
| `POST /api/share.revoke` | Owner Peer | `{ id }`; answers `{ revoked }` |
| `GET /share/<id>/…` | `public` | The shared page; `/share/<id>` without the slash redirects to `/share/<id>/` |

A share id is 24 random bytes in base64url. A conversation link records its Session and the Session's latest title. A path link resolves a relative path against the Session's workspace directory through `workspaceFiles.scopeOf`, stores the real path, and records whether it is a file or a folder; only regular files and directories can be shared.

The `public` route policy keeps the request-source policy's Host check, which defends against DNS rebinding, and admits GET and HEAD requests whatever their `Origin` or `Sec-Fetch-Site` header says. A link opened from a page on another site, and the opaque-origin requests of a sandboxed shared page, therefore reach the route.

Each page request reads the current state. A conversation page reads the Session through `sessionQuery.readSession`, formats it with `formatSessionMarkdown`, and renders the Markdown with micromark and its GFM extension, which escape raw HTML and drop unsafe link protocols; the formatter's own collapsible "previous messages" wrappers are the only HTML elements restored after rendering. The page script polls `live?version=<event count>`, which answers 204 while the count is unchanged and otherwise the new transcript HTML. A read failure answers 503 without the error text.

Folder requests decode each path segment once and refuse empty, hidden, separator-bearing, or malformed segments. The real path of the target must stay inside the shared folder's real path without passing through a hidden entry, and the shared path must still be its own real path. A file is opened without following a final symbolic link and checked again on the descriptor. Its media type comes from its extension; a type browsers do not display, such as `video/mp2t` for `.ts`, becomes `text/plain` when the first 8 KiB hold no NUL byte and decode as UTF-8.

Every response carries `Content-Security-Policy: sandbox` with scripts, forms, popups, modals, and downloads allowed but not `allow-same-origin`, plus `Cache-Control: no-store`, `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`, and `Access-Control-Allow-Origin: *`. Generated pages also limit styles and scripts to a per-response nonce, images to `data:` URLs, and connections to the page's own server, and they refuse framing. Page text follows the viewer's `Accept-Language` in the eight Web UI languages.

| File | Role |
|---|---|
| [`src/index.ts`](src/index.ts) | Plugin entry: `Config`, owner routes, and the public pages |
| [`src/store.ts`](src/store.ts) | Storage domain, record validation, and the link registry |
| [`src/files.ts`](src/files.ts) | Path confinement, file opening, media types, and listings |
| [`src/conversation.ts`](src/conversation.ts) | Transcript rendering and the live-update script |
| [`src/page.ts`](src/page.ts), [`src/page-text.ts`](src/page-text.ts) | Page shell, response headers, Markdown rendering, and viewer text |
| [`src/errors.ts`](src/errors.ts) | Filesystem error classification |
| [`src/client/`](src/client/) | Menu actions, the share dialog, and its controller |

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [Session log export](../../session-query/session-log-export/README.md) — the Markdown transcript a conversation page renders.
- [Web server](../../host/webserver/README.md) — route registration and route policies.
- [Client connection](../../client/connection/README.md) — the request-source policy and `trustedHosts`.
- [Experimental packages](../README.md) — the group these opt-in packages belong to.

-----

<a id="model-experience"></a>
## Model Experience

### Share links

#### What the model sees

Nothing. Creating, opening, and revoking links happens in the browser and on the Web server. The plugin registers no tool or system-prompt section and writes no Session event; link records live in the `share_links` storage domain.

#### Token effect

Zero. No model request changes.

#### KV Cache effect

None. The request prefix does not change.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- A link has no expiry, password, or per-viewer access; it works for anyone who has it until it is revoked.
- Shared files are read from the Web server's own filesystem. A conversation whose workspace lives on another machine, such as over SSH, cannot share its files.
- A conversation page polls for changes; each poll reads the Session, and a changed Session renders its whole transcript again.
- A shared website's absolute paths, such as `/app.js`, resolve against the Web server root rather than the shared folder; relative paths work.
- File responses carry no range support, so a browser cannot seek a large video before it finishes loading.
- A process with write access inside a shared folder could swap a directory for a symbolic link between the confinement check and the open; only the final path component is checked on the descriptor.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

`tests/loader-composition.host.spec.ts` boots the Web server, Connection, the JSON storage stack, and this plugin through the Loader and drives the owner API and public pages over real HTTP, including Host, `Origin: null`, cross-site, traversal, and hidden-path requests. The **Open** link in the dialog and the conversation page's polling need a real browser to observe the sandbox; check them with `dsh web` and a browser after changing response headers.

</details>
