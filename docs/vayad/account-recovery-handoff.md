# Account deletion and recovery

## 31 December · Production hold

[HANDOFF.md](../../HANDOFF.md) tracks the current release. The [deletion preflight](release-access.md#check-account-deletion-separately) found one retained copy and no installed scheduling function on production. Keep processing disabled. Request separate approval for resolving the retained copy after verifying recovery and retention needs.

The worker now returns a generic 503 before updating its readiness timestamp when a matching backup schema exists. A healthy empty queue still returns 200. A timestamp already recorded can remain current for up to two hours. Database checks still protect the individual request before provider access and erasure. The isolated PostgreSQL rehearsal tested a matching prefix and a similar unrelated name, unchanged readiness, no provider calls while blocked and successful processing after the test transaction rolled back.

Codex owns this draft on the main baseline `7faf1e19`. Do not enable scheduling in production at this checkpoint.

## Implemented on 28 December 2026

- Migration `20261228030000_account_recovery.sql` adds status, schedule and explicit reactivation. There are 720 hours from scheduling to the cutoff. Opening the app never cancels a request. A fresh session must confirm reactivation before the cutoff. Pending users lose workspace access.
- The private worker interface uses leased jobs, provider checks, backoff, a readiness heartbeat and transactional finalization. It preserves shared data and blocks unsafe removal. Existing manual cases need independent review.
- Apple settings, privacy controls, sign-in gating and local export checks handle a suspended account. A late scheduling response cannot close an unrelated login.
- The migration manifest ends in `1a9965f7e2a55545e0bf605f580e2fbede70f790f0c7bc04b6a66c3a1a4a3bdb`. Nine isolated PostgreSQL fixtures passed on fresh and upgraded baselines before the last race fix. The concurrency check passed twice after that change. Twenty-five portable Swift tests passed with stand-ins for Apple services. Syntax parsing passed. These checks do not establish native or live readiness.

## Remaining work in order

1. CI and metadata checks are wired. The final checksum passed fresh, restored and proposal-first runs, concurrent requests and the 16 preflight checks on PostgreSQL 17.12. Reconcile the manifest, bootstrap and preflight with the earlier guest changes before combining PRs.
2. Surface HTTP 423 for suspended accounts after authentication, preserve the guarded Apple revocation path and prevent fallback to a free workspace. Add a scheduler-authenticated worker with a dedicated database role. Use the leased functions to withdraw Apple, Google and messaging credentials outside transactions. Recheck holds, leases, grant identity and shared ownership on completion. Verify failure, recovery and duplicate execution with fake providers.
3. Add web and Android settings, scheduling, suspended sign-in and explicit reactivation. Clear only that account’s local data. Update the privacy and retention disclosures, support instructions and policy hashes. Document backup retention, legal holds, pending cloud objects and subscription management accurately.
4. Inspect the eight new synthetic recovery captures after Xcode tests. Finish device checks. Validate sign-out, session expiry, reactivation, stale exports and the exact deadline across clients.
5. Obtain separate approval for the migration, worker credentials and release. Rehearse on synthetic data. Confirm readiness, alerts, backups and failure recovery before accepting real requests. When rolling back, preserve existing requests and deadlines. Never reset the queue, shorten the grace period or erase production data as a test.

## PR #70 continuation from 141d7641

Codex owns the personal API lock, shared web and Android account gate and leased worker. Test the authenticated 423 signal and narrow Apple exception first. Then exercise status, explicit scheduling, stale sessions, deadline and reactivation with synthetic accounts. Test leased work with fake providers only. Existing manual requests must retain their own path. Never activate the worker, change a real account or publish a build from this checkpoint.

### PR #70 · suspended personal API access

Codex extended the verified identity middleware from 141d7641. Only a validated personal session with the exact suspended response receives 423, with GET and POST on the Apple disconnect path still subject to owner checks. The new test reproduced 503 before the fix. All 139 focused API tests, Ruff and strict mypy passed after it. Continue the [recovery handoff](account-recovery-handoff.md) with web and Android gating and the isolated worker. No live operation or release approval.

## Scheduled recovery candidate after 4746a7dc

The shared web and Android sign-in gate reads the authenticated status after MFA and before account data. A malformed result blocks entry. A fresh session must choose Reactivate account. Server time determines eligibility. Existing manual requests keep their review flow. When the worker is unavailable, the separate manual request remains clearly identified. The scheduled screen removes this owner's browser records and leaves the device limit intact. Export checks status again before handing over a file.

The disabled GET handler at /api/v1/automation/internal/account-deletion processes one lease. It requires the scheduler bearer secret, VAYAD_DELETION_ENABLED=1, a TLS-verified VAYAD_DELETION_DATABASE_URL with the dedicated vayad_deletion_login authorized only for vayad_deletion_runner, and the existing Apple and mail credential settings. Each transaction verifies the role. Provider calls run between transactions. A lost lease, hold, changed provider snapshot, failed withdrawal or rejected completion stops removal. Repeated calls rely on provider revocation being idempotent. Shared connections are skipped. Only Apple grants, private Gmail access and Telegram webhooks can be revoked here. The owner must still remove other provider permissions.

Do not provision a login, start a scheduler or accept real scheduled requests at this checkpoint. Rehearse the full role, provider and database integration in isolation first. Check races with a new shared connection during remote revocation, monitor failed and stalled requests, verify backups and retry after interruption. Review the 2026-12-28.1 policy changes before publication. Confirm the effective date at release. Verify Android picker returns, web multi-tab suspension, Apple devices and screenshot coverage. Apply the status migration before deploying this client or sign-in will be blocked.

### PR #70 · recovery and worker verification

Codex continued from 4746a7dc. The shared client gates account access and JSON exports, and handles scheduling, reactivation and the deadline. The scheduler handler is disabled and has no cron entry. The policy catalog and version hashes distinguish scheduled and manual cases. Nineteen synthetic Chromium recovery and privacy checks passed including a 320 × 640 light recovery capture inspected locally. The export guard and policy updates followed this browser run. The 145 targeted API checks passed with one deprecation warning, including synthetic provider, retry and duplicate poll cases. Ruff and strict mypy passed. Full regression, linked PostgreSQL worker rehearsal, native testing, policy acceptance and owner approvals remain open in the [recovery handoff](account-recovery-handoff.md). No live action.

## 29 December · Integrated publishing candidate

PR #73 wires a Vercel GET to `/api/v1/automation/internal/account-deletion` at minutes 07, 22, 37 and 52 UTC each hour. The job authenticates first. Unless `VAYAD_DELETION_ENABLED` is exactly `1`, the authenticated response reports disabled and the job never opens the database or records readiness. An enabled but misconfigured job returns 503. Each poll processes at most one due account. Track overdue requests, failures and queue depth as well as the last healthy database poll. Alert before the two-hour readiness window closes. A scheduler HTTP success alone does not prove readiness.

In a disposable local PostgreSQL 17.12 restore, the real worker under a restricted role processed a request created through the authenticated scheduling RPC. No provider call ran before the deadline. A synthetic Apple outage preserved the account and invoice through backoff. Recovery revoked the simulated grants, removed the account and invoice, cleared the notification address and ignored a replay. The manual reviewer path also passed. The mock providers never contacted Apple, Google or Telegram.

Production remains disabled. Before activation verify the backup and recovery plan, apply the approved account recovery migration, provision the isolated worker login and verify all provider credentials. Rehearse with authorized test identities, check shared records, legal holds, cloud objects and backup retention, and verify alerting. Keep manual handling available for exceptions and preserve every existing deadline. Never test by erasing a customer account.
