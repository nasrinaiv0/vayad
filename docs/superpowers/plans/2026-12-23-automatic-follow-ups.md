# Automatic follow-ups implementation plan

**Goal:** Send approved reminders from a person's own mailbox, reading only that client's emails first, switched off by default.

**Architecture:** Three new tables behind database functions. The person's screens use the existing mailbox login. The scheduled job and the client's page use a new login that cannot reach anything else. Reading (`client_mail.py`), deciding (`client_reply.py`) and running (`follow_up_runner.py`) are separate files.

**Spec:** [design](../specs/2026-12-23-automatic-follow-ups-design.md). Built test-first in one session, by the owner's standing instruction.

## Constraints

- Off without `VAYAD_FOLLOW_UPS_ENABLED=1`, `VAYAD_FOLLOW_UP_DATABASE_URL` and the mailbox settings. Gmail also needs `VAYAD_GMAIL_READING_ENABLED=1`.
- Every provider call goes to a fixed address with a client address in it. No text or subject in logs or tables.
- No database connection is open while a provider answers.
- Tests use stand-ins. No real mailbox, email or hosted database.
- The strict site policy stays as it is. The secret in the client's link stays after `#`, so it is never in a request address.

## Review focus

1. A reply that quotes our reminder ("already paid, reply here") must not count as "paid".
2. Two jobs at once, or a job killed halfway: never a second copy.
3. Pause pressed while the job is reading: nothing is sent.
4. The client's date, the person's time zone and daylight saving.
5. A search result from someone whose name contains the client's address.

## Tasks

- [x] **1. Decide** `client_reply.py`: `decide(emails: Sequence[ClientEmail], *, label: str, message_id: str) -> Outcome` with `Outcome = Literal["send", "more_time", "paid", "question", "stop", "unclear"]`.
- [x] **2. Read** `client_mail.py`: `read_client(source: Source, client: str, since: datetime) -> list[ClientEmail]`. Gmail, Graph and IMAP. Errors: `ReadRefused`, `ReadFailed`.
- [x] **3. Permissions** `mail.py`, `mail_tokens.py`: `with_reading(cfg)`, exact scope check for both sets. Existing connections unchanged.
- [x] **4. Database** `20261223210000_automatic_follow_ups.sql`: acceptance columns, `follow_ups`, `follow_up_steps`, `follow_up_settings`, functions and SQL test, hash and workflow lines.
- [x] **5. Person's API** `follow_ups.py`: start (after an accepted email), list, pause, continue, remove, pause all, accept for an app password. `mailboxes.py`: acceptance in the sign-in.
- [x] **6. Job** `follow_up_runner.py`: take, read, decide, claim, send, record. `vercel.json` schedule.
- [x] **7. Client's page** `follow_up_choice.py` and `features/followUps/ChoosePayDate.tsx`.
- [x] **8. Screens** `features/followUps/`: Automation card, accept page, follow-up setup after an email, list.
- [x] **9. Words** privacy policy, terms, Help, handoff, manual steps. Full checks.
