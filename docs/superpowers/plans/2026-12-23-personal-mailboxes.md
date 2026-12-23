# Personal mailboxes implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Send Email to client from the person's own mailbox.

**Architecture:** One new private table set behind security-definer functions, one Python module per concern (vault, SMTP, routes, sending), and one web feature folder. The Gmail and Outlook OAuth exchange, the credential keys and the callback URL are reused.

**Spec:** [design](../specs/2026-12-23-personal-mailboxes-design.md)

## Global constraints

- No live call in any test. No secret in a log, error or response.
- Strict TypeScript and mypy; no `any`.
- Migration is forward only and listed in `migrations.sha256` and both database workflows.

## Review focus

- App password pasted with spaces (Google and Apple show them in groups): spaces are removed for Yahoo and iCloud only.
- Connection lost after the message was handed over: "may have been sent", never "nothing was sent".
- Token expired between connecting and sending: refreshed once, without asking.
- Mailbox disconnected in another tab: "no longer connected", nothing sent.
- Host name that resolves to a private address: refused before any connection.

### Task 1: storage
- [ ] `supabase/tests/personal-mailboxes.sql`: no direct table access; another account and a revoked session are refused; ten attempts an hour; ten mailboxes; reconnect replaces; send claim returns `new`, then `accepted` or `unknown`; a refused send can be retried; account deletion removes everything.
- [ ] `supabase/migrations/20261223180000_personal_mailboxes.sql`: tables `personal_mailboxes`, `personal_mailbox_states`, `personal_mailbox_attempts`, `personal_mailbox_sends`; role `vayad_mailbox_api`; functions `begin_mailbox_oauth`, `complete_mailbox_oauth`, `begin_mailbox_check`, `save_mailbox`, `list_mailboxes`, `read_mailbox`, `refresh_mailbox`, `flag_mailbox`, `remove_mailbox`, `claim_mailbox_send`, `finish_mailbox_send`.

### Task 2: vault and SMTP
- [ ] `services/api/mailbox_vault.py`: `seal(keys, binding, credential) -> bytes`, `unseal(keys, binding, envelope) -> Credential`, where `Credential = OAuthCredential | PasswordCredential`.
- [ ] `services/api/mailbox_smtp.py`: `check(server, login)` and `send(server, login, sender, recipient, message) -> SendOutcome`; `public_address(host) -> str`.
- [ ] Tests against a local TLS SMTP server.

### Task 3: connecting
- [ ] `services/api/mailboxes.py`: `GET /api/v1/mailboxes`, `POST /mailboxes/{provider}/authorize`, `POST /mailboxes/{provider}/complete`, `POST /mailboxes/password`, `POST /mailboxes/{id}/disconnect`.

### Task 4: sending
- [ ] `services/api/mailbox_send.py`: one MIME message for Gmail upload, Graph and SMTP; claim, send, settle.
- [ ] `invoice_email.py`: `mailbox_id` on preview and send; 409 for a possible repeat.

### Task 5: web
- [ ] `apps/web/src/features/mailboxes/`: list and connect sheet in Settings, From choice in Email to client.
- [ ] Browser tests at 320, 390, 834 and 1440, light and dark, keyboard and axe.

### Task 6: policies, docs, full checks, draft PR
