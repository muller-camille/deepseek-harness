# Agent Note: Per-conversation recipients and delivered files in result emails

Status: implemented

## Problem

[Turn-result emails](2026-12-24-turn-result-emails.md) sent every conversation's results to one list typed in Settings, and carried only the answer or error text. Owners run conversations for different people, so one list either over-shares or makes the owner forward each email; and a turn whose result is a file, such as a report, a spreadsheet, or a chart the agent delivered, reached the inbox as a pointer to Harness instead of the file.

## Decision

- **Recipients per conversation, typed in a dialog.** **Email me the result** opens a dialog in which the owner types the conversation's addresses, separated by commas or new lines; it starts from the default recipients in Settings. **Save** switches the conversation on with that list, **Cancel** changes nothing, and a conversation switched on offers **Change email recipients** beside **Stop emailing results**. Each delivery goes to the conversation's own list. The dialog and the subscribe route both refuse an empty list or an entry that is not a mailbox address.
- **Settings holds the default list, which may be empty.** `to` is the list the dialog starts from, the recipients of a conversation switched on without its own list, and the recipients of the test email; switching emails on no longer requires it. The test email, and a turn of a conversation without its own list, fail with `EMAIL_NO_RECIPIENTS` while it is empty.
- **Released records keep working.** The storage domain moved to version 2 with `compatibleVersions: [1]`: a version 1 record carries only `since` and uses the default recipients current at each delivery. Records are validated when the domain opens, recipients included.
- **Delivered files are attached.** The files a turn delivered through `present`, its `deliverables/presented` events, are read through the workspace file service at the recorded path, the view the Web UI opens a delivered file through, and attached in delivery order while their total fits `maxAttachmentBytes`, 7 MiB by default. The body lists every delivered file with its size and, for a file not attached, the reason: it does not fit, it no longer exists, it could not be read, attachments are off, or no file service is mounted. nodemailer receives the bytes the plugin read, with file and URL access still disabled.

## Alternatives considered

- **Recipients typed in chat.** The agent would parse addresses from a message and switch the conversation on; that puts a delivery setting in model-visible text, lets an injected instruction choose recipients, and needs a tool the model can call to send mail.
- **Recipients only in Settings, with a per-conversation override list in Settings.** Settings would grow a table keyed by conversation that the owner fills away from the conversation it concerns.
- **Attach the files the turn changed.** The changed-files summary covers every edit, including scratch files and lockfiles; a delivered file is one the agent declared as the result.
- **A per-file limit beside the total.** One total bounds the message size the server sees, which is what refuses an email; a per-file limit adds a second number without changing that bound.
- **A 10 MiB default.** Encoding grows attachments by a third, so 10 MiB becomes about 14 MB of message, over the 10 MB limit that Postfix and many relays apply by default; a refused message loses the answer as well as the files. 7 MiB stays near 9.8 MB.
- **Retry without attachments when the server refuses the size.** It doubles the exchanges for one failure class and still fails when the refusal has another cause; the limit is the owner's control instead.

## Consequences

Owners send each conversation's results to the people it concerns without forwarding, and delivered files arrive with the email; the files leave the machine to the owner's relay and those recipients, which the README states beside the limit that switches attachments off. The default recipients may now be empty, so a conversation switched on by the released version stops receiving mail when the owner clears that list. A server whose message limit is below the encoded attachment total refuses the whole email until the owner lowers `maxAttachmentBytes`.
