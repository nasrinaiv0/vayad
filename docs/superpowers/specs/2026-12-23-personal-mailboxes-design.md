# Send invoices from your own mailbox: design

**Why.** Clients trust an estimate that comes from the business's own address. The owner asked for "email connectors such as outlook, gmail, yahoo, mail, etc." and for the email to be exactly the person's own template. The template part is done; this is the sending part.

**Goals**
- A person connects a mailbox in Settings › Connected Accounts and picks it as From in Email to client.
- Gmail and Outlook connect by signing in with Google or Microsoft. Vayad can only send.
- Yahoo, iCloud Mail and any other mailbox connect with an app password over SMTP.
- The client gets the same email either way: the template pages, the message and the PDF.
- One tap on Send never sends the same email twice.

**Not goals.** Reading mail, scheduled or bulk sending, business-workspace reminders (separate, still off), Yahoo sign-in (needs Yahoo's approval).

**It has failed if** a password or token is ever shown, logged or kept after disconnecting, or if Vayad says an email was sent when it does not know.

## Approaches

| | Trade-off |
| --- | --- |
| **A. App passwords for mailboxes without sign-in** (chosen by the owner, 23 December 2026) | Covers every mailbox. An app password can usually read mail too, so a leak would expose those mailboxes. |
| B. No stored passwords | Safer. Yahoo and iCloud people would send from Vayad's address. |

## Rules

1. Credentials are sealed with AES-256-GCM. The key is held by the server, never the database, and each seal is bound to its owner, provider and address.
2. A password is only used to sign in and send. The form says what an app password can do before the person types it.
3. SMTP is TLS only, on port 465 or 587, to a public address. The name is resolved once and that address is used, so it cannot change to an internal one. Certificates are checked against the name.
4. Each account can try ten sign-ins an hour and connect ten mailboxes.
5. The database checks the live session and MFA on every call. Connecting and sending need Premium; seeing and disconnecting do not.
6. Mail providers cannot spot a repeat. Vayad records a scrambled form of each send before it starts and clears it after a day. A repeat of an accepted email returns the first result. A repeat of an unknown one is refused, and the person is told to check their Sent folder.
7. Deleting an account deletes its mailboxes.
8. Without a connected mailbox, Email to client sends from Vayad when Resend is set up. Otherwise it asks the person to connect one.

## Calls made while designing (mine, not the owner's)

- Personal workspaces only, like Email to client.
- Reconnecting an address replaces it.
- Replies go to the connected address.
- "Other mailbox" asks for the server name and offers 465 and 587 only.
- Off until `VAYAD_MAILBOXES_ENABLED=1` and its database login and keys are set.
