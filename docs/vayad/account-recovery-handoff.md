# Account deletion and recovery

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
