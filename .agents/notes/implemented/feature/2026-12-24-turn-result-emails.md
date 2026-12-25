# Agent Note: Turn-result emails through the owner's SMTP server

Status: implemented

## Problem

A long agent turn can run for minutes or hours, and the owner of a `dsh web` server often leaves the browser while it runs. Nothing tells them when the turn ends, with an answer or with an error, unless they come back and look. Deployments that may only talk to the owner's own services cannot use a hosted push or chat service for this; the one channel every such site already runs is its own mail relay.

## Decision

[Result emails](../../../../packages/host/email-notifications/README.md) are a built-in Web plugin, `@deepseek-ai/dsh-host-email-notifications`, composed into every Web profile with `enabled: false`. While it is off it opens no connection and hides its menu action. While it is on, it connects only to the SMTP server its settings name, over a fresh connection per email, with nodemailer's file and URL content loading disabled.

- **Opt-in per conversation.** The owner switches a conversation on from its menu, **Email me the result**, and off with **Stop emailing results**. The choice is a durable record in the plugin's own storage domain, keyed by Session id; no conversation sends mail until it is switched on.
- **Recipients from Settings.** One or more addresses typed in Settings receive every email. Nothing looks addresses up in a directory. [Per-conversation recipients and delivered files](2026-12-25-result-email-recipients-and-files.md) supersedes this choice: each conversation now has its own list, and the Settings list is the default it starts from.
- **Which endings send.** `completed` and `max-tokens` send the turn's last written answer; `error` and `interrupted` send the failure. `aborted` (the user, a parent, a hook, or shutdown stopped the turn), `blocked`, `forked`, a `completed` turn that made no model call, and endings other plugins add send nothing.
- **Observation point.** The plugin listens to `turn/end`, the exact settlement of a turn, and reads the turn's events with `Session.readEvents` from the `turn/start` position it recorded. It writes nothing to the Session, so no model request changes.
- **Failures stay out of the turn.** A delivery runs in the background; a failure is logged as a warning and shown in Settings as the latest delivery, with the server's reply. Nothing is retried.
- **Owner routes.** Four owner-only Connection Fetch routes read and set the per-conversation choice, read the latest delivery, and send a test email with the saved settings, following the share-links plugin's route pattern.

## Alternatives considered

- **Email every conversation.** One switch in Settings would email every turn of every conversation, including subagents and scheduled runs; the owner who wants one long task reported would get a stream of mail they did not ask for.
- **Look recipients up in the LDAP directory.** Signed-in users share one owner identity, so there is no per-user address to look up, and the lookup would add a second directory dependency to a feature that needs one address.
- **A hosted push or chat channel.** It needs outbound traffic to a service the owner does not run, which these deployments forbid.
- **A pooled SMTP connection.** It keeps a socket open to the relay between turns for a feature that sends a few messages a day, and it needs its own reconnect handling.
- **`agent/turn-stopping`.** It also fires for a turn a listener keeps alive by steering, so it would report a result that is not final.
- **A projection of the last answer.** A registered projection would checkpoint answer text for every Session, subscribed or not, to serve an explicit read that happens once per subscribed turn.
- **A Remote service instead of Fetch routes.** The routes carry four small JSON exchanges owned by one plugin; the Fetch registry already restricts them to the owner, and the share-links plugin set the precedent.

## Consequences

The owner learns when a chosen conversation's turn ends without watching the browser, and the only new network destination is the relay the owner configured; the answer text and the conversation title, and since [delivered-file attachments](2026-12-25-result-email-recipients-and-files.md) the files the turn delivered, leave the machine to that relay and the recipients' mail systems. The link in each email opens the Web UI rather than the conversation, because the Web UI has no per-conversation address. A delivery lost to a relay outage is not retried, and the latest-delivery status resets when the plugin restarts.
