---
description: "Email the answer or error of each turn in the conversations you switch on, through your own SMTP server; built into Web profiles and switched on in Settings."
kind: "package-reference"
---

# @deepseek-ai/dsh-host-email-notifications

## Summary

Get an email when a turn ends, so a long task can run while you are away. Every Web profile includes result emails switched off; while they are off, nothing is sent and the conversation menus show no email action. Fill in your SMTP server, sender, and recipients in Settings → Email results and switch them on; then choose **Email me the result** in a conversation's menu, and each later turn there emails its answer or error until you choose **Stop emailing results**. Harness connects to your SMTP server and nothing else.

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

The [Web bundle](../../bundle/web-app/README.md) inserts the `email-notifications` row in every profile, with no settings, so result emails are present but off. While `enabled` is false, the plugin opens no connection, sends nothing, and hides the menu action; the per-conversation choices you made earlier are kept.

### 1. Configure the server

Open Settings → **Email results** and fill in the SMTP server, port, connection security, sender address, and recipients. When the server requires a sign-in, enter the username and type the password in **Password**: it is saved in the credential store under the name in **Password credential name**, `SMTP_PASSWORD` by default, and never appears in the profile files. Set **Harness address** to the address you open Harness at, such as `http://harness.example.com:8080/`, to add an **Open Harness** link to each email.

| Security | Port | Behavior |
|---|---|---|
| `starttls` | usually 587 | Connects in plain text, upgrades with STARTTLS before anything is sent, and fails when the server cannot upgrade |
| `tls` | usually 465 | Connects with TLS from the first byte |
| `none` | usually 25 | Never encrypts; mail and any password cross the network as plain text. Use it only for a relay on the same computer or a trusted network |

The same settings can be written to the row in `$DSH_HOME/profiles/<profile>/cordis.patch.yml`, where `<profile>` is `web` for `dsh web`. Settings in this file stay editable in Settings; settings given with `--patch` do not. Address the shipped row by its id; an `- insert` with the same id replaces the shipped row.

```yaml
- id: email-notifications
  config:
    enabled: true
    host: smtp.example.com
    port: 587
    security: starttls
    username: harness@example.com
    from: harness@example.com
    to: [me@example.com]
    linkBaseUrl: http://harness.example.com:8080/
```

### 2. Test and switch on

Save, then choose **Send test email**: it sends to the recipients with the saved settings, whether or not emails are switched on, and the section shows whether the server accepted it or the server's reply when it did not. Turn on **Enable result emails** and save. Saving refuses to switch emails on while the server or the sender is missing or no recipient is listed, and the Host refuses such a write from any other surface; a profile file that sets `enabled: true` without them fails to load the row.

### 3. Choose conversations

Open a conversation's menu, in its header or in the sidebar, and choose **Email me the result**. From then on, each turn of that conversation that ends sends one email:

| Turn ending | Email |
|---|---|
| `completed` | `Harness: <title> — answered`, with the last text the model wrote in the turn |
| `max-tokens` | The same, with a note that the answer reached the model's output limit and may be cut off |
| `error` | `Harness: <title> — failed`, with the error message |
| `interrupted` | `— failed`: Harness exited before the turn finished, and resuming the conversation closed the turn |
| `aborted` | None: the turn was stopped by you, by a parent agent, by a hook, or by Harness shutting down |
| `blocked` | None: a policy refused the input before any model call |
| `forked` | None: only a fork's copied history carries this ending |

A `completed` turn whose input was withdrawn before any model call sends nothing, and an ending that another plugin adds sends nothing. An untitled conversation is named `Untitled conversation`. The email is plain text: the answer or error, cut at `maxAnswerChars` characters with a note, then the conversation title, the end time in UTC, and the **Open Harness** link when `linkBaseUrl` is set. Choose **Stop emailing results** in the same menu to stop.

### What is sent and where

Each email goes to the SMTP server in **SMTP server** and from there to the addresses in **Recipients**; this project operates neither. It carries the answer or error text of one turn, at most `maxAnswerChars` characters, the conversation title, the end time, and the link when `linkBaseUrl` is set; the test email carries no conversation content. When **Username** is set, the account and the password from the credential store are sent to the same server to sign in. Nothing is sent while **Enable result emails** is off, which is the default, or for a conversation not switched on. Switching emails off keeps the per-conversation choices and does not delete mail already delivered. The [design note](../../../.agents/notes/implemented/feature/2026-12-24-turn-result-emails.md) records why emails are per conversation and go only through your own server.

### Failures

A failed delivery never affects the turn. It is logged as a warning, `email-notifications: could not email the result of turn <n> of <conversation id>: <reason>`, and Settings shows the latest delivery since the plugin started, sent or failed, with the server's reply. A server that refuses some recipients counts as a failure even though the others received the email. Emails are not retried.

### Configuration

| Field | Default | In Settings | Meaning |
|---|---|---|---|
| `enabled` | `false` | yes | Whether conversations switched on email their turn results |
| `host` | required while enabled | yes | SMTP server host name or IP address, without a scheme or a port |
| `port` | `587` | yes | SMTP server port |
| `security` | `starttls` | yes | `starttls`, `tls`, or `none`, as described above |
| `username` | none | yes | Account to sign in with; no sign-in when absent |
| `passwordEnv` | `SMTP_PASSWORD` | yes | Credential reference holding the account's password, read only when `username` is set |
| `from` | required while enabled | yes | Sender address; the display name is `Harness` |
| `to` | `[]`, one required while enabled | yes | Recipient addresses |
| `linkBaseUrl` | none | yes | The address users open Harness at; emails link to it when set |
| `timeoutMs` | `30000` | no | Budget for connecting to the server and for each SMTP exchange |
| `maxAnswerChars` | `20000` | no | Most characters of answer or error text one email carries |

An internal certificate authority is trusted through the `NODE_EXTRA_CA_CERTS` environment variable. To remove result emails from a profile entirely, including the Settings section and the menu action, add `- id: email-notifications` with `disabled: true` to the profile's `cordis.patch.yml`.

The generated [configuration catalog](../../../docs/config-catalog.md#deepseek-aidsh-host-email-notifications) is the exhaustive source for every accepted field.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

`apply` opens the `email_notifications` storage domain, whose `subscriptions` table holds one record per conversation switched on, keyed by Session id. It registers four owner-only Connection Fetch routes and a `session/event` listener. Every route and every turn end reads the volatile policy at the call; emails are on only while `enabled` is true and `host`, `from`, and at least one `to` are set.

| Route | Answers |
|---|---|
| `GET /api/email-notifications.session?sessionId=<id>` | `{ enabled, subscribed }` for one conversation |
| `POST /api/email-notifications.subscribe` | Body `{ sessionId, subscribed }`; switches the conversation on or off and answers its state |
| `GET /api/email-notifications.status` | `{ latest }`: the latest delivery attempt since the plugin started, or `null` |
| `POST /api/email-notifications.test` | `{ delivery }`: sends the test email with the saved settings, or refuses with `EMAIL_SETTINGS_INCOMPLETE` |

`TurnWatcher` keeps the `turn/start` position of each Session's open turn and drops it on `turn/end` and `session/disposed`. On `turn/end` of a subscribed conversation it maps the ending to an outcome; `agent/turn-stopping` is not used because it also fires for a turn a listener keeps alive. For an answered turn, the email reads the turn's events with `Session.readEvents` and takes the last non-empty text of its `assistant/message` events; a turn that started before the plugin loaded, or whose events cannot be read, gets a pointer to Harness instead of the answer. The title comes from `ctx.sessionTitle` when that service is mounted.

`Outbox` runs each delivery as one tracked task: it resolves the password through the credential reference when `username` is set, sends through nodemailer, which loads at the first delivery so a Host that never sends and the WebWorker preview never import it, over a fresh connection with `disableFileAccess` and `disableUrlAccess`, logs the outcome, and records it for the status route. The SMTP connection uses the configured `timeoutMs` for connecting, the greeting, DNS, and socket inactivity. Unloading the plugin aborts the exchanges in flight and waits for them to settle. Every message carries `Auto-Submitted: auto-generated`, so out-of-office responders do not answer it.

`Config` wraps the schema's Standard Schema validation, which Cordis runs at activation, for each volatile update, and before the configuration editor persists a Settings write, so `enabled: true` without the server, the sender, or a recipient is refused before it reaches the profile file. The Settings section repeats the rule to mark the empty fields.

The browser half registers the menu contributions on the `sessionHeader` and `session` targets; each opening asks the session route, so the action follows Settings and other browsers at the next opening. While the Host serves the row's settings and the credentials Remote, it registers the `email-results` Settings section after LDAP sign-in. The section stages the row's volatile fields, writes the password through `credentials.set` after the section is saved, and reads the status route each time it opens.

| File | Role |
|---|---|
| [`src/index.ts`](src/index.ts) | Plugin entry: the store, the routes, and the turn reports |
| [`src/config.ts`](src/config.ts) | `Config`, the enabling requirement, and the SMTP settings a delivery reads |
| [`src/turns.ts`](src/turns.ts) | Turn outcomes and the turn watcher |
| [`src/message.ts`](src/message.ts) | The plain-text emails |
| [`src/outbox.ts`](src/outbox.ts) | Background delivery and the latest outcome |
| [`src/mailer.ts`](src/mailer.ts) | One SMTP exchange through nodemailer |
| [`src/store.ts`](src/store.ts) | The per-conversation subscription records |
| [`src/client/`](src/client/) | Menu actions and the Settings section |

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [LDAP sign-in](../authentication-ldap/README.md) — the other Web feature that is built in and off until Settings switches it on.
- [Settings](../../settings/settings/README.md) — volatile fields and the forms that edit them.
- [Client connection](../../client/connection/README.md) — owner-only Fetch routes.

-----

<a id="model-experience"></a>
## Model Experience

### Result emails

#### What the model sees

Nothing. The `email-notifications` plugin reads the Session log after a turn ends and registers no tool or system-prompt section; it writes no Session event.

#### Token effect

Zero. No model request changes.

#### KV Cache effect

None. The request prefix does not change.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- The **Open Harness** link opens the Web UI, not the conversation: the Web UI has no address for one conversation.
- The latest delivery shown in Settings resets when the plugin restarts; the log keeps every outcome.
- A failed delivery is not retried, and a turn that ends while emails are off is not emailed later.
- Recipients are the same for every conversation; there is no per-conversation address.
- The record of a conversation switched on stays after the conversation is deleted.
- The email is plain text; Markdown in the answer is sent as written.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

The delivery specs run against a real `smtp-server` on a loopback port, so plain, STARTTLS, and TLS connections, sign-in, refused recipients, timeouts, and aborts are exercised over TCP. `tests/smtp.ts` generates one self-signed `localhost` certificate per process and adds it to Node's default CA set with `tls.setDefaultCACertificates` for the duration of a test, so the product code verifies certificates as it does in production.

</details>
