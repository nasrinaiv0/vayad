# Reminder delivery acceptance

## Scope and plan, 30 December 2026

Codex is checking the personal email runner on `codex/publishing-candidate` from
`29c43c2a2bf0438bb431536d2bc20bcf8a39f0da`. PR [#72](https://github.com/nasrinaiv0/vayad/pull/72)
left a gap between the final balance read and the send claim. Checks on the
earlier automation work in [#11](https://github.com/nasrinaiv0/vayad/pull/11)
and [#42](https://github.com/nasrinaiv0/vayad/pull/42) cover separate queues.

First reproduce a payment racing a reminder, consent withdrawal, repeated
failures and a crash after dispatch. Then update the existing runner and
private PostgreSQL functions in `20261230031500_follow_up_delivery.sql`.
Preserve the seven runner permissions and the current web and Apple status
fields. Keep each provider call outside the database transaction. Test with
two isolated database sessions, synthetic account fixtures and in-process
mail providers. Check a fresh install and a backup upgrade, unchanged grants,
tenant boundaries, duplicate responses and provider uncertainty. Keep
scheduling, real mailboxes, business issuance and payments disabled.

The review also covers the shared web and Apple follow-up summary. A paused
delivery problem needs its own explanation, so people can tell a lost
provider response from a client reply. Rehearse the existing status fields
through the web fixture and Apple tests without changing the API schema.

Codex resumed the [PR #73](https://github.com/nasrinaiv0/vayad/pull/73)
rehearsal on the same base. A payment removal can change a partial balance
just as a new payment can. Exercise both operations against an in-flight
claim in `tools/verify_personal_mailboxes.py`, using the existing payment
lock, two connections and a local PostgreSQL 17 socket. Check that a
recipient refusal or a client’s stop reaches the right account, that
an ambiguous outcome stays paused and that both apps explain the hold.

## What changed

The final check and the send claim share the account lock used for recording or removing a payment. The runner reads the invoice again after obtaining that lock. A full payment pauses the reminder. A missing or changed balance prevents the prepared message from being sent. Payment or consent changes after the claim cannot recall an email already being handed to the provider.

A request to stop covers the client's other follow-ups in the same account, including a request outside the original email thread. A permanent recipient refusal pauses active reminders to that address. A content or sender refusal does not mark the client as unreachable. An unconfirmed handoff stays paused for review. A mailbox that needs authentication asks the user to reconnect. An interrupted check or a confirmed temporary failure gets two scheduled retries, after one and two hours. A third failure pauses the follow-up. Changing the payment date while delivery finishes cannot put a superseded date back in the queue.

The web and Apple sheets explain the pause, recommend checking the Sent folder when delivery is uncertain and distinguish delivery failures from replies. Help distinguishes a recorded payment from a bank transfer. People must still record their payments or stop the follow-up. The app cannot observe their bank.

## Verification and remaining work

Codex exercised the database functions and API against synthetic users, an isolated PostgreSQL 17.12 cluster, in-process provider responses and two connections. The tests cover a full and partial payment, payment removal, consent changes, replacement credentials, a late client choice, duplicate completion, off-thread stop, tenant separation, temporary and permanent refusals, a lost provider response and a worker crash. See [the SQL cases](../../supabase/tests/follow-up-delivery.sql) and [mailbox rehearsal](../../tools/verify_personal_mailboxes.py).

The clean installation and restored upgrade both passed. The separately seeded 67-migration backup had SHA-256 `b31390090944b7ca2eb5eb04045a08ccc86c4259cf8cae0721baa4de17325854`. Both new migrations preserved four plans, seven steps, two unknown outcomes and the prior end time. The active ambiguous plan became paused. The other account remained unchanged. This is evidence about fixtures only.

Before the approved upgrade, stop taking new work and reconcile outstanding claims. Take a verified backup. Apply the [four migrations in order](store-lifecycle.md#before-any-change). Check runner privileges, counts, held steps and pending claims before deploying. Keep scheduling off until the matching runner is deployed. If rollout fails, pause the worker, preserve evidence, check the provider's Sent folder and correct the issue forward. Never turn an unknown result back into an automatic send.

Open checks include real provider permission changes, mailbox delivery, asynchronous bounces, interrupted network connections, consent revocation and simultaneous payment changes on the deployed revision. Verify each approved provider with owner-controlled recipients only. Review messages and history for duplicate sends and confirm STOP behavior before any public rollout.
