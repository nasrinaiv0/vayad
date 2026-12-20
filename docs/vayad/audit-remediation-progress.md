# Vayad P0-P4 audit remediation — checkpoint 1 (2026-12-07)

## 19 December · REL1 before implementation

Codex on 6814b31, separate from #35 and auth recovery. Preserve the deployment kill switch. Implement read-only revision-bound service smoke checks, exact remote main validation and a proposed protection policy. Verify the release checks fail closed on mixed responses, public entitlements, unexpected flags and redirects. No deploy, secrets, provider activation or admin change. Test using synthetic fixtures. Native preflight will verify existing original icon dimensions and runtime IDs without resizing or signing.

## 19 December · REL1 and native asset preflight

Before commit and draft PR, Codex on codex/release-evidence from 6814b31. Add [controlled release checks](controlled-release.md), draft DB contract, [market review](market-release-evidence.md), Git revision response header and full membership prerequisite for mail availability. Verify pinned 1024 Apple and 512 Play PNG dimensions during packaging without changing assets. 17 unittest, 381 pytest (two warnings), strict mypy, Ruff and OpenAPI drift passed. Real metadata checks failed all four criteria as expected on hosted 019. New candidate clean and restored databases passed. No provider connections, migrations, deployment or native binaries. Verify independently before release.

Before #36 follow-up commit, Codex on 812480a. Require the #35 verified export projection in the compatibility check. Hosted and synthetic 019 fail all four checks. Older candidate before PRIV1 fails the export check. Clean and restored 019 with 3c9599d pass all four. Static Apple/Android identifier, privacy manifest, entitlement and transport preflight tests now join the icon tests. 19 unittest cases passed. No device or SDK build claimed. Move the early progress note away from the #35 append point.

## Scope and safeguards recorded before commit
This integration candidate is based on PR #19 `fb789a05bf22ac55aa542943a990e8ff780a2166`, not a merge into main. Source heads: PR #16 `c6c352c3ab592db9c8d7b2a456a4c0b6ef0306b9`, PR #18 `df475f99d9ef8b08135ed43ec5ce3fd72dd151f1`, common baseline `381b07d977829d510db11a6551c8ac2fa45acae9`. Preserve all existing refs and PRs. Main remains `a81c4ce3594f73f44ec7c3979f909ba897531b20`. Production alias was `7d07d4c90662c8568df40fd56637d594be460fa1` at audit. No deployment, signing, paid execution, provider activation or branch merge authorized. Public repository; do not commit private artwork, data or credentials. The candidate disables Git-triggered Vercel deployments globally in its configuration. Standard public GitHub Linux CI only; Apple workflows stay manual.

## 19 December · AUTH1 before source changes

Codex, separate worktree on 6814b31. DB scope in #35. Recover the sign-in return parser and tests from 6d73a2a, adapt to the newer account gate. Reject ambiguous callbacks, scrub secrets before network activity and display local recovery text. Preserve existing expired-link navigation, paid decisions and mail routing. Before evidence captured in the isolated non-demo sign-in server in Chromium for both themes at ten sizes. Repeat after changes and check browser, accessibility and builds. No hosted provider or release change.

## 19 December · authentication and mailbox returns

Before commit and draft PR, Codex from 6814b31 adapted the unmerged sign-in parser and fixtures in 6d73a2a. Changes cover account/privateWorkspace, signInReturn, Landing, App, mailReturn and browser tests. Scrub duplicate, malformed or unexpected callback credentials before exchange. Never echo provider text. Reject ambiguous mailbox completions. Preserve PKCE and manual email-code recovery, older expired-link navigation and the five destinations.

Typecheck and production build passed. 46 focused callback, onboarding-hardening and mail tests passed before the layout adjustment. A separate final run on alternate loopback ports passed 45 of 46. The original onboarding assertion expected port 4173 and received the actual alternate origin on 4273. Keep the original check and require a standard-port rerun. Chromium captured the synthetic cancellation screen before and after at all ten requested widths, light larger text and dark standard text, reduced motion, no main horizontal overflow. Single-pass dev-server lab medians for LCP were 1520 and 1598 ms. Maximum observed layout shift decreased from 0.06074 to 0.00031 by rendering the resolved notice on the first layout. 19/20 at or below 2.5 s in each run. No field, INP or full visual acceptance claim. Runtime captures supplied privately. Independent review, real-device provider verification, Apple service configuration, MFA recovery and release approval outstanding. No deployment.

## Changes
- Reuse exact three-way nonconflicting blobs for the four PR #16 changes (including blob-URL CSP logo fix), and the three PR #18 rate-limit operator/test/doc files. Reconcile env configuration, rate-limit guidance and deployment controls with the backend candidate. Restore main's README and owner-approved frontend-quality directive, retain backend's more recent AGENTS/CLAUDE charter. No new frontend implementation or claim of Claude execution.
- New `services/api/draft_snapshots.py`: versioned complete personal-draft input, strict terms/dates and existing storage compatibility, canonical bounded encoding and SHA-256 retry identity, authoritative Decimal totals, fail-closed restore. Digest is corruption/retry evidence, not an authorization mechanism. No route or storage is exposed. Preserve legacy rows; never synthesize missing financial inputs.
- New synthetic regression suite: 11 targeted tests passed locally using Python 3.13 and Pydantic 2.13 with transcribed existing engine source (not a full lockfile or exact-head run). The new module and test local Git hashes were 715f0bbc9c9cac53c736cbeef28830bebf645dd6 and 696b785bf8d8ab9cc0ed97eabf77006a004d3c89. Full CI required. Discovered and fixed acceptance of bool/float payment terms in local validation.
- Review-draft privacy content expanded for profile data, browser copy, conditional design provider, and export scope. Still review-only; no legal approval implied. Provider flags unchanged.
- The advisor hardening proposal has been promoted to [migration 022](../../supabase/migrations/202612090022_advisor_hardening.sql) for review. Revoke unnecessary event trigger EXECUTE and preserve equivalent SELECT-policy union; do not drop the trigger. Rehearse actual hosted event trigger and two identities before adopting as a CLI-generated migration.

## P0 migration/recovery hold
Supabase Free project; four historical records map to 11 original files. 010–016 remain pending. Previous exact seven file SHA-256 checks and CI established synthetic baseline, not restored live state. Local environment has no PostgreSQL or Supabase CLI and cannot resolve GitHub via direct network. Connected tools cannot list or export a fresh restorable backup. No paid branch, no extraction of private records, no replay, no production DDL/history modification. Operator must create secure logical backup (roles/schema/data, storage separately), verify timestamp/checksum, restore in isolated compatible environment, rehearse exact 010–016 and reviewed hardening, test hosted Auth and the deployed app, verify effective grants and before/after counts. Preserve all original history. Leaked-password protection requires a paid plan; keep passwordless paths and verify rate limits.

## P1 remaining integration
Implement actual immutable snapshot storage through an authenticated server boundary with additive migration, strict tenant scope, active session/MFA verification, transactional same-payload retry comparison, and exact server-calculated totals. Preserve legacy incomplete snapshots and label them as such; prohibit silent defaults. Recurring copies must preserve full content and recompute dates in the schedule timezone before enabling; reject unsupported or incomplete sources. Update export and retention, ensure no bypass via direct table writes. This contract alone does not fix the deployed save/reopen path. Do not enable issuance, payment, email, paid AI or scheduler execution.

## Claude frontend and native UI handoff (P2-P4)
Read root AGENTS.md and CLAUDE.md, approved design manifest, original branding and existing reference assets; do not recreate unavailable originals or upload private data. Implement typed snapshot integration with Codex-approved API, round-trip every field, explicit legacy warning, idempotent save and retry, offline/conflict-safe profile sync, sign-out/clear-device minimization, profile included in exports, and genuine disabled-provider feedback. Remove false automatic-sync promises. Optimize spacing, buttons, fonts, the approved dock, safe areas, keyboard/focus, motion/transitions, reduced motion/transparency, contrast and accessible errors. Capture real mobile/tablet/desktop light/dark screenshots and compare against references. Coordinate native API parity with Codex; real iPhone/iPad simulator and Android project/build acceptance are pending. No signing, store release, paid macOS or provider calls. Independent authorized Claude Opus reviewer must differ from author, review layout, accessibility, performance and all affected contracts; no claim of review unless actually obtained.

## 19 December 2026 · BILL1 · Play test verification

Codex before commit on codex/play-sandbox-verification from 6814b31. [Google Play test purchase assessment](play-billing-sandbox.md) adds play_billing.py and a bounded HTTPS read in provider_http.py. Synthetic lifecycle tests cover monthly and annual plans, expiry, cancellation, grace, malformed responses and wrong account. 421 API tests passed with two warnings, 11 repository tests passed, strict mypy and Ruff passed. Independent review, real sandbox purchases, product configuration and store integration remain outstanding. No live entitlement or deployment.

## Acceptance
Fresh integrated exact-head CI and deployment inventory check; verify no deployment or signing was triggered. Consolidation of main history, old conflicting #6/#7 and native PR #13 must be reviewed for redundancy and missing changes before a release; do not close or merge any existing PR. Hosted two-account MFA, backup restoration, actual full-draft persistence/recurring round trips, native builds, legal/tax review, live provider and release approval remain separate gates.


## Checkpoint 2 — complete-draft persistence proposal and recovery rehearsal
Precommit scope: exact parent `5b429f7e13138db9dfa4f640c8e19e5205a728dd`. [CI 47822870345](https://github.com/nasrinaiv0/vayad/actions/runs/47822870345) failed at Ruff I001 in the new snapshot tests; the isolated database job passed. Correct import order without weakening checks. Preserve all existing refs, production deployment, existing migration bytes and manual native workflows.

The Python repository adapter consumes a verified personal-owner principal, including signed-token session ID and assurance, recalculates authoritative Decimal totals, and writes through a narrowly granted private SQL function. The additive proposal binds immutable full snapshots to the parent draft and owner via a composite FK. The SQL boundary checks active session, user and MFA, restricts direct browser writes and rejects changed-payload or cross-owner ID conflicts. Legacy records remain explicitly partial. Complete recurring copies retain all content and update issue and due dates to the scheduled local occurrence; the existing locked worker advances the rule atomically. The proposed personal export includes snapshots and profile, checks active session, and bounds aggregate size. No public HTTP endpoint or live login is provisioned. Full browser save/open and export integration remain assigned to Claude.

Precommit tests: exact prior workflow proved the snapshot contract and legacy PostgreSQL tests; new SQL and Python integration tests await the fresh CI run. CI will dump and restore a disposable synthetic database, apply the proposal, exercise the actual repository adapter with concurrent retries, run tenant/session/MFA/export and recurrence checks, and rerun existing concurrency coverage. These are not a backup of the hosted database. The local sandbox cannot reach GitHub directly and lacks PostgreSQL and Supabase CLI. Keep SQL under proposals until isolated tests, independent review, actual hosted backup restoration, CLI-generated migration and release approval are complete. Do not replay or modify 001–016. No live auth settings changes, provider activation, signing, deployment, paid execution, or merge. Claude independent review is required but no authorized Claude runtime is available in this chat. Review secure synchronization, frontend API integration, responsive design, safe-area layout, typography, buttons, motion, reduced-motion behavior, accessibility, and native UX against approved references; record actual reviewer and rendered screenshots.

### Checkpoint 2a — concurrency regression correction (precommit)
Exact head `801e4542179c8ed45ce20e4179607cdffc9b08af`, [CI 47834200017](https://github.com/nasrinaiv0/vayad/actions/runs/47834200017): disposable synthetic dump/restore, proposal DDL and fixture setup succeeded. The Python concurrency test caught SQLSTATE 23505 on invoice_drafts_id_owner_unique. A target-specific ON CONFLICT (id) did not absorb the second unique constraint's conflict. Change to targetless DO NOTHING for this insert only, then retain the explicit same-owner, exact JSON payload check, rejecting all conflicting/legacy IDs. Do not remove the composite FK or the concurrency test. Fresh CI is required. No hosted backup, migration, deployment, role provisioning or approval occurred.

## Checkpoint 3 — Codex backend and HTTP hardening

Starting from PR #20 head `68558a9a4e93e06fd7f329d19f2aecf8a983c497` and base `fb789a05bf22ac55aa542943a990e8ff780a2166`. The starting head passed Invoice foundation CI. No inline review comments or submitted reviews were present when checked. Codex owns the API, SQL proposal, deployment headers, and acceptance tests. The existing branch stays a draft with Git-triggered Vercel deployments disabled. Planned verification uses the pinned toolchains and synthetic database fixtures. No hosted writes, deployment, signing, provider enablement, native runner purchases, or merge are in scope.

The API will accept complete personal draft contents behind an explicit default-off server flag and a dedicated TLS database login. It will distinguish an owner's legacy record from a complete snapshot without exposing another tenant's records, reject conflicting retries, and leave issued invoices and the existing legacy browser path intact. The API contract covers validated invoice data. Sender overrides, logos, and other device-only presentation assets remain outside this snapshot version. Claude owns the browser editor integration and must preserve that distinction. Verify bearer workspace scope, expired or revoked sessions, MFA, exact totals, concurrent retries, export and recurring snapshots against disposable data. Apply uniform private-response headers at the ASGI boundary and strengthen Vercel's document headers. Review changes against the existing OAuth redirect and blob image allowances.

Implemented GET/POST and generated OpenAPI and TypeScript types. The browser cannot submit authoritative totals. Save returns the same snapshot on identical retry, rejects conflicts, and opens storage only for a verified personal owner. Identity now lives in the authentication module. API tests check generic private error responses, browser cache headers, JSON limits, and TLS and role enforcement. CI applies the client policy consolidation proposal in the restored database and reruns personal, tenant and account-assurance checks.

Local evidence: Python 3.14.4 passed 118 pytest and 11 importer/config tests. Ruff, strict mypy, TypeScript and the production web build passed. Both dependency advisory scans reported no known vulnerabilities. Disposable PostgreSQL 16.16 passed the clean schema suite, synthetic backup and restore, adapter concurrency, owned legacy reads, cross-tenant denial, complete recurring copy, export and revoked-session/MFA tests. No hosted backup was used. The verified hosted baseline immediately before publication was Vercel production SHA `7d07d4c90662c8568df40fd56637d594be460fa1`. See exact-head CI for the final browser and database status.

[CI 47837766162](https://github.com/nasrinaiv0/vayad/actions/runs/47837766162) passed the database job on `144d7b30c4ad3274e2278ffe34dafcfd7a607def` and passed 82 of 83 browser cases. The sign-in contrast scan sampled partially transparent elements during the opening transition. The browser test now waits for the dialog's finite opening animations before running the same assertions. Two different onboarding timeouts in local Chromium runs also reproduced on pre-change head `68558a9a4e93e06fd7f329d19f2aecf8a983c497`; both cases passed in that exact-head CI run for `144d7b3`. The local production bundle mounted under the candidate CSP without violations. Vercel showed no deployment for `144d7b3` and the production SHA retained its previous value.

The corrected sign-in contrast check passed in the pinned Chromium build. A read-only check of the production web response showed HSTS `max-age=63072000`. The candidate uses the same two-year duration to preserve the live transport policy.

## 19 December 2026 · MAIL1 · reconnect recovery

Codex on codex/atomic-mail-reconnect from 6814b31, before commit. [Mail safety](mail-reconnect-safety.md) records the failed PostgreSQL and identity tests, atomic repair, proof and remaining provider requirements. 387 API tests passed, strict mypy and Ruff passed. No change to scopes, deployments or live delivery. Independent review pending.

## Checkpoint 4 — P0 upgrade rehearsal and P1 recurrence cutover

Starting head `82ceb5c5f199b4ecd1e4b92a9d87bc4cdd32ccdc` passed both jobs. Codex owns the SQL, disposable migration rehearsal and rollback evidence. Read-only hosted Supabase history on 2026-12-07 confirmed four records through repository migration 009. The pending sequence is 010–016. Preserve the original migration files and retain both hardening changes under proposals until the hosted restore gate passes.

Rework CI to back up synthetic data at the verified 009 boundary, restore it, apply 010–016 in order, and test the two proposals against restored records. Keep the fresh-install job coverage. Fixtures must include a pre-existing legacy profile, partial source and enabled schedule. After the snapshot proposal, only a complete owner-bound source may be scheduled or resumed. Existing unsupported schedules will pause during the proposed cutover, with their source and run history retained. The worker will select only complete snapshots. Validate direct database writes, session isolation, export, retention and concurrent recurrence with complete sources. Keep runtime activation, production changes, UI integration and signing outside this checkpoint.

The local PostgreSQL 16 rehearsal restored the seeded 009 dump and applied all seven checksum-matched migrations, then both proposals. Legacy profile, draft and run data survived. The schedule paused at cutover and owner and cross-account attempts to bypass the source rule failed. Export and snapshot retention checks passed, as did the legacy baseline and complete-snapshot worker races. Supabase returned no development branches. A hosted logical backup and a permitted restore environment are still required for the production schema rollout.

## Checkpoint 5 — reconcile the deployed onboarding changes

Vercel lists production deployment `dpl_Gnr3PAG185P8oQaktUDbjDE4XDoT` on `9ea46ae46af679a44c9099a09e8697386ee9ae7e`. PR #20 lacks the Claude-authored commits for that deployment's onboarding, keyboard handling, motion and accessibility. Reuse deployed commits `b96a5d9`, `8ecef10` and `9ea46ae`, preserve UI ownership and check file equivalence for their frontend paths. Reconcile conflicts by preserving the backend's verified identity, durable quota, fail-closed provider behavior and deployment safeguards. Verify the combined contracts, browser/accessibility tests and production security headers. Production rollout also requires exact-head independent review and staged hosted acceptance.

The combined frontend source, browser tests, runner config and recovered brand asset match deployment `9ea46ae` byte for byte, except for the generated API schema. The design provider keeps the durable quota and single-request transport, with a shorter provider timeout under the live 30-second function limit. The fallback tests verify an approved quota is committed before simulating an interrupted provider response. Local checks passed 121 pytest tests, 11 importer/config tests, strict type checks, Ruff and the production bundle build.

Read-only catalog metadata confirmed hosted PostgreSQL 17.12 and the active `ensure_rls` event trigger with direct execute grants for browser roles. The synthetic 009 restore and pending rollout also passed locally on PostgreSQL 17.12. Its fixture verified that revoking the direct grants preserves the trigger's automatic RLS behavior. No hosted backup, migration edit, staged user, provider call or deployment was used in these tests.

## Checkpoint 6 — production-only catalog preflight and privacy parity

Starting head `c79bfe7817349c96edd4b4fbba2941f4c75e03c4` passed both CI jobs. The owner selected the production Supabase database and asked to skip creating a hosted staging project for now. Read-only production checks confirmed the 009 baseline, RLS and denied anonymous reads on existing draft, profile, client and recurrence tables. The verified identity RPC, full snapshot table and durable design quota are absent. No recurring worker heartbeat is recorded.

Vercel currently lists production commit `6eb3abb84162f23bd220ce21c9b31cee58794726`. Carry its design privacy routing and email template into PR #20 while preserving the verified identity, database-backed quota, single-request transport and disabled deployment safeguards. Test the routed request, fallback behavior against the pre-quota schema and compatibility with the existing draft-only deployment. A hosted staging project is optional for an isolated restore; the production database is the source of the backup and the eventual rollout target.

The candidate now sends the same ordered model defaults and fixed zero-retention routing. Malformed overrides fall back to the defaults. The missing quota function on the production baseline is modeled by a regression test that verifies the built-in design fallback and confirms there is no provider call. Python 3.14.4 passed 126 pytest cases, 11 importer/config tests, Ruff and strict typing. The sign-in template is included as source. Hosted email configuration remained outside this change.

## Checkpoint 7 — master release remediation

Codex owns this engineering checkpoint. Starting candidate is PR #20 at
`2b630e60935108d00d0cc81f4dc4807a5825fa55`, stacked on PR #19.
Current `main` is `a81c4ce3594f73f44ec7c3979f909ba897531b20`.
The production alias points to deployment `dpl_CrTvEt3bQjdTW5gvzAGGrkBtTeQ9`
at `4f57285b66261f6e2bfea4505ef71cf8e2d3b725` on PR #16.
Carry forward the two deployed Claude-authored sign-in commits with original
attribution. Keep the consolidated Python backend, generated contract and global
Vercel Git deployment exclusion. Resolve the main merge by retaining the newer
owner charter and running the recovered mascot assertions against current source.

Supabase read-only discovery confirms PostgreSQL 17.12 and four platform
history entries representing repository migrations through 009. The advisors
identify browser-role execute grants on the RLS event-trigger function,
overlapping client SELECT policies, three missing foreign-key covering indexes
and disabled leaked-password protection. Keep prior SQL files intact. Validate
proposal changes against fresh and restored synthetic PostgreSQL before any
separately approved production rehearsal. Preserve existing indexes until there
is workload evidence.

- [x] Resolve GitHub candidate refs and production alias.
- [x] Read hosted migration history, policies and advisors.
- [ ] Reconcile main, deployed sign-in, and stacked source.
- [ ] Run synthetic migration, policy and finance tests and record exact SHA.
- [ ] Verify complete snapshot fields and hand off generated contracts.
- [ ] Obtain exact-head CI, hosted acceptance and independent review.
- [ ] Record separate release decisions for draft web, financial web and native.

### Local implementation and verification

- [x] Merged the verified base from main and recovered the two deployed,
  Claude-authored sign-in commits. Preserved the global Vercel Git
  deployment restriction and recovered the original mascot test.
- [x] Added private draft revision arbitration, party and reference
  fields, prepared PNG branding, and fixed-discount and inclusive-tax
  calculation. Regenerated the API and TypeScript contracts.
- [x] Rehearsed database advisor, complete-draft and collection heartbeat
  proposals on synthetic PostgreSQL 17.12. Verified active sessions,
  MFA, tenant isolation, duplicate retry, competing revisions, recurrence
  and the existing queue, issuance and AI quota races.
- [x] Restricted paid model selection to the approved ordered set and
  tightened isolated payment link scope and overpayment records.
- [x] Added the Claude contract handoff and separate NO-GO decisions.
- [ ] Publish and retarget PR #20 when GitHub write authentication is
  restored. Verify remote CI and obtain independent review.
- [ ] Complete production backup rehearsal, subsequent gated rollout,
  live-provider sandbox acceptance and native build and distribution checks.

See the [release checklist](master-release-checklist.md) and the
[Claude Opus integration handoff](complete-draft-handoff.md).

## Checkpoint 8 — Settings and draft PR merge preparation

PR #20 is the integration target. Starting head
`e296498446dca14e7e30758c977968caca2ee4b7` targets `main` at
`a81c4ce3594f73f44ec7c3979f909ba897531b20` and passed [Invoice
foundation](https://github.com/nasrinaiv0/vayad/actions/runs/47906912793)
and [Branding review](https://github.com/nasrinaiv0/vayad/actions/runs/47906912819).
Settings PR #15 is already in its ancestry. Keep the stack open while the
consolidated review proceeds, and compare the residual draft changes by
file and commit before any separate branch edits.

Codex will tighten the Settings database session checks and bound the complete
personal export with synthetic upgrade and two-account checks. The existing
Settings flows call Supabase directly, so FastAPI verification alone does not
cover these reads and writes. Keep this SQL in the reviewed upgrade proposals
and preserve hosted behavior until separately authorized. Claude Opus owns
the web and native UI. No production or merge approval was requested here.

- The Settings proposal preserves the existing RPC and table interfaces.
  It checks a current session for personal and Settings data, including
  profile, privacy requests, recurring rules, owner drafts, contacts and
  workspace defaults. Profile timestamps now come from PostgreSQL. The
  direct export rejects a response larger than 8 MiB, including the profile.
  The API advertises complete-draft configuration only for a valid dedicated
  database URI and verified identity configuration.
- Verified 154 Python tests, 11 importer and configuration tests, strict
  mypy and Ruff. A local PostgreSQL 17.12 restore passed the Settings cases,
  snapshot adapter, independent tenant and MFA checks and recurrence race.
  Current feature, UI and production boundaries are in the [Claude handoff](complete-draft-handoff.md).
- Draft stack review found PRs #10, #11, #14, #15, #17 and #19 already in
  the consolidated ancestry. PR #16's deployed application source and tests
  are present, with the current generated schema used in #20. PR #13's
  manual Codemagic workflow is identical. PR #18's Auth operator tool,
  tests and guide are identical, while current settings examples and
  Vercel restrictions are expressed by the consolidated configuration.
  PRs #6 and #7 are earlier conflicting entry points to the already
  integrated feature lines. Review and prepare #20 as the merge target.
  Existing branch and PR state remains available for audit.

### International Settings and legal documents

Following the scope additions, retain the Philippines as the only reviewed
market and keep issuance and payment authorization independent of any new
locale or currency. Add the licensed, reproducible Settings catalog with
249 country and territory choices, 184 language choices, and 178 current
ISO 4217 codes. Support authoritative draft previews, complete draft
storage and draft PDFs for the 165 codes with published precision. Preserve
the existing partial-save and issuance currency boundaries. Claude Opus owns binding these controls to the UI and
adding any approved application translations. Expand the API's three legal
review drafts to describe the current behavior, data handling, export, and
retention and identify approval prerequisites.

## Checkpoint 9 — deployed frontend reconciliation and scoped database connections

Codex starts from draft PR #20 at `161be57fdef77b9d7862668aa099999d9fe22d70`
against `main` at `a81c4ce3594f73f44ec7c3979f909ba897531b20`.
The baseline passed [Invoice foundation](https://github.com/nasrinaiv0/vayad/actions/runs/47914393910)
and [Branding review](https://github.com/nasrinaiv0/vayad/actions/runs/47914393888).
GitHub shows no submitted reviews on PRs #16 and #20. The production alias
now serves `938c5d87f57ac862ed4bb5f7375e580043ff170f` from PR #16.
Bring the two Claude-authored changes since `4f57285` into the integration
candidate as published and verify the resulting frontend with the current
backend. Preserve their original authorship and the global deployment restriction.

Read-only configuration checks still show the four Supabase migration records
corresponding to repository migrations through 009. Vercel variable inventory
was read by key and target without decrypting values. Production declares JWT,
design and worker variables. Preview declares browser Supabase and recurring
worker variables. A separately verified staging database remains outstanding.
The hosted presence of a variable establishes neither its value nor readiness.

The backend scope is URI admission and PostgreSQL worker roles. Reuse the
existing runner roles and scoped DB functions, normalize invalid configuration
errors, preserve TLS verification and prevent use of elevated logins for worker
operations. Use synthetic PostgreSQL credentials and configuration tests.
No production data, provider calls, permissions or credential changes are needed.

The integration cherry-picked Claude's published `4931286` and `938c5d8`
as `248324e` and `914dd87`. The public API and generated frontend types
are unchanged. The existing complete-draft and market Settings handoff
continues to apply.

Draft persistence, design quota and worker adapters now validate explicit,
single-host PostgreSQL URIs. The workers verify the authenticated login and
assume their existing restricted roles within each transaction. The recurring
endpoint rejects ambiguous authorization headers. A disposable PostgreSQL
17.12 check verified that a dedicated worker could assume its role, could
not select business profiles as that role and that unrelated or RLS-bypass
logins were rejected. The role fixtures were rolled back. Local verification
also passed 167 Python tests, 11 importer/configuration tests, strict mypy,
Ruff, TypeScript, production compilation and contract regeneration without
drift. No SQL migration accompanies these changes.

Before any hosted worker rollout, verify both dedicated logins against the
approved environment and check that the expected roles can be assumed and
have only their documented routine permissions. Exercise a synthetic idle and
claimed-job batch there and confirm heartbeat, bounded retry and recovery.
The runtime now returns an unavailable response or unsuccessful worker exit
for a misconfigured login. The hosted environment still requires separately
approved migration and sandbox acceptance. Record the published SHA and its
exact-head CI in PR #20.

## Checkpoint 10 — private draft lifecycle and account rights

Codex begins from draft PR #20 at `6dd031de5b0c34917ae8010ece0c17624a16de1a`,
against `a81c4ce3594f73f44ec7c3979f909ba897531b20`. The prior head passed
Invoice foundation and Branding review. First implement verified-session draft
removal and a bounded, paginated personal export, then add an operator check
for verified account-deletion completion. Keep the existing direct export and
market controls compatible. Use the existing private draft adapter and scoped
PostgreSQL role. Deletion targets the current revision, removes its revision
chain, cancels associated future recurring runs and preserves independent copies.
Use disposable PostgreSQL and two synthetic accounts for authorization, retries,
concurrency and cancellation tests. Claude owns subsequent UI integration.
The database work remains an isolated proposal pending qualified review and
approved rollout. Git-triggered Vercel deployment remains disabled.

Local acceptance passed 169 Python tests, strict TypeScript and Python checks,
Ruff, the locked web build and a restored synthetic PostgreSQL 17.12 baseline.
The rehearsal verified a real delete/edit race and private export, non-disclosing
deletion, recurring source cancellation with independent copies preserved, and
operator completion after synthetic Auth identity removal. Review copy is now
`2026-12-07-review.4`. Enable draft deletion and paged export with the separate
`VAYAD_DRAFT_PRIVACY_ENABLED` flag only after the staged rollout checks.

- Complete draft proposal SHA-256
  `0de84e0e075770f0ad6ca22ff5ff32930f27c005326e20c7fdd2079b53b69e5f`
- Personal records privacy proposal SHA-256
  `6114f02f91c51a4c5876043376ed0c4f768b16034cff1f70ade91f5b7fdfab50`

## Checkpoint 11 — transactional invoice corrections

Codex continues on PR #20 after the private draft lifecycle commit. Implement
an immutable correction record against the existing issued snapshot, bounded
minor-unit credits and unpaid voids, exact retries and balance reads. Use the
same invoice lock for money admission and the existing collection queue lock
for workflow changes. Keep corrected invoices out of automated collection
until the approved consumers are ready. Require separate market clearance
for corrections. Verify two-account permissions, financial totals, payment
and collection barriers, and concurrent transactions in disposable PostgreSQL.

The internal correction ledger passed isolated PostgreSQL 17.12 tests for
authorization, release gating, currency, idempotency, revoked checkout,
immutable issuance, and rejection of concurrent credits above the receivable.
Strict checks and 171 Python tests passed locally. The standalone correction
proposal has SHA-256
`251683282d08988e050f70e476042513924ada608a3cfa93d5d84e5adc5c0f3f`.
Statutory credit-note output, downstream adjusted-amount display and
provider acceptance require follow-up before activation.

## Checkpoint 12 — sandbox payment provider verification

Implement PayMongo test-mode checkout notification verification in the existing
payment boundary. Bind accepted notifications to trusted merchant and checkout
registration and compare exact minor units, currency and payment intent.
Exercise provider-formatted fixtures and in-memory reconciliation only.
Production checkout, provider onboarding and live settlement are separate gates.

The PayMongo test-mode adapter validates the raw signed notification, rejects
live mode, and checks the checkout and exact amount against server-owned
registration. Synthetic tests exercise duplicate events, a second event for a
committed payment, and malformed or mismatched notifications through the
existing reconciliation engine. Hosted checkout creation, durable provider
bindings, refunds/disputes, Maya verification and provider sandbox acceptance
remain open. No provider request was sent.
[PayMongo webhook verification](https://docs.paymongo.com/docs/developer-tools-webhook-setup-management#securing-a-webhook)
[PayMongo checkout paid event](https://docs.paymongo.com/docs/developer-tools-webhooks-events#payment-channels)

## Checkpoint 13 — shared AI provider recovery

Reuse the existing durable quota and approved model/privacy routing. Add a
private, shared failure circuit and bounded outcome receipts, with a single
recovery probe after cooldown. Record provider outcomes without business data,
briefs, model output or customer identifiers. Verify admission, cooldown,
recovery and stale/out-of-order outcomes on disposable PostgreSQL and inject
fake provider timeouts. Budget alerts remain an operations integration.

The circuit shares the existing account and daily quotas and falls back after
three consecutive failures or abandoned receipts. A generation fence prevents
old attempts from closing a newer circuit or completing the recovery probe.
The local design suite and synthetic PostgreSQL rehearsal passed failure,
timeout, duplicate outcome, single-probe and recovered admission checks.

## Checkpoint 14 — verified collection controls

Use the existing assignment and job records for explicit pause, resume and
stop. Replace browser column writes with a scoped RPC that checks the live
Supabase session, current membership and expected workflow state. Serialize
with the current worker, audit each operation, and preserve unresolved
dispatch evidence. Exercise tenant denial, replay and settlement blocks on
disposable PostgreSQL. Keep provider delivery disabled.

The synthetic rehearsal passed viewer denial, direct column-write denial,
exact command replay, conflicting replay denial, unknown dispatch holds,
resumption after recorded resolution and stopping scheduled work.

## Checkpoint 15 — server-side mail authorization state

Codex adds durable single-use Gmail and Outlook OAuth authorization state.
Bind it to the verified account, session, workspace and approved provider
configuration. Persist only a state digest and reconstruct the PKCE verifier
on the server. Verify expiry, concurrent retries, authentication and role
changes without contacting either provider. Keep connection UI and token
exchange behind their separate acceptance gates.

Disposable PostgreSQL and nine local mail tests passed bound-session,
single-use and expiry checks. The PKCE challenge and verifier match without
storing the verifier or callback state in the database. Provider app approval,
token exchange and refresh storage, real mailbox disconnect and delivery
acceptance remain external gates and implementation work. Gmail and Outlook
delivery remains disabled.

## Checkpoint 16 — reproducible unsigned Apple build evidence

Codex pins the Apple verification image and project generator to published
versions, verifies the generator release checksum, and sets the workflow to
test on both device families. Record the commit, exact SDK toolchain and
artifact hashes. Validate scripts and downloaded archive locally. Actual
Apple simulator and macOS results require the approved macOS runner.

Verified the official XcodeGen 2.49.0 archive SHA-256 and layout, the Codemagic
Xcode 27.2 image, and shell/YAML syntax for three native test destinations.
Both workflows still require a manual start. Apple build evidence and signing
remain separate approval gates.

## Checkpoint 17 — redacted API response telemetry

Codex added server-generated request IDs and structured response logs with
registered operation, status and duration. The API regression checks the
logged operation and correlating ID without request parameters, supplied
tokens or caller-supplied IDs. Local verification passed 179 tests, strict
mypy and Ruff. Hosted alert thresholds and destinations remain operational
acceptance.

### Mail token exchange and refresh

Codex added the provider-protocol exchange and refresh methods to the private
mail adapter. Server checks pin endpoints and OAuth scopes, validate response
shape and expiry, reject scope escalation and retain a still-valid refresh
credential when the provider does not rotate it. Transport ambiguity returns
a sanitized error without retrying the exchange. Eight synthetic tests passed
through a fake transport. Durable credential provisioning and mailbox
acceptance remain separate from these protocol checks.

## Checkpoint 18 — Android package foundation and release evidence

Codex implemented the approved shared React/Capacitor direction as a pinned
Android shell on API 37. It packages the original assets and content policy,
restricts API transport to the approved HTTPS origin, disables app backup
and includes a Keystore-backed session bridge. The Android npm audit found a
vulnerable CLI-only archive dependency. The pinned tar 8.1.5 override passes
the scoped audit with zero findings and Capacitor sync. Standalone JUnit
verified the production API-origin rules. Gradle reached SDK resolution but
could not build the checkout using the unregistered Android platform
archives. The workspace requires a licensed SDK Manager installation before
an APK or AAB can be recorded. Device auth, app links, signed artifacts and
store acceptance remain open.

The amended correction proposal adds a member-scoped current balance RPC.
The disposable rehearsal verified exact integer-string amounts, missing
records and denial across workspace boundaries. Current proposal SHA-256
`1031d2111e61e56ce7280039e3c998fd4cb328f646aee5997e45b8ef702d27f9`.

## Checkpoint 19 — independent Maya sandbox payment inquiry

Treat the callback as an inquiry hint. Bind it to the server-registered
checkout and retrieve the verified payment status from the documented Maya
sandbox origin. Validate merchant-specific amount, currency and reference,
and emit one stable event ID for terminal paid evidence. Test through a
synthetic inquiry transport and the existing isolated reconciliation ledger.

The Maya adapter's eight synthetic tests passed inquiry binding, duplicate
reconciliation and exact money checks. Callback fields cannot set the
settlement amount or status. The trusted provider result must match the
registered payment, currency and reference. Both provider adapters use only
sandbox contracts. Hosted checkout, durable provider ingestion and live
refund, dispute and settlement acceptance remain open.
[Maya Checkout webhooks](https://developers.maya.ph/reference/configuring-your-webhook-for-maya-checkout)
[Maya payment inquiry](https://developers.maya.ph/reference/getpaymentviapaymentid-1)

## Checkpoint 20 — durable rule approval and enrollment

Reuse Python's approved RuleDefinition, digest and scheduling engine to enroll
one verified workspace workflow and its jobs in a single PostgreSQL
transaction. Keep approval, workspace authorization and collection enablement
independent of the customer UI. Exercise same-ID retry, tenant denial, stale
financial state and queue rollback against disposable data.

Local tests verified that the database writes the assignment and every
approved job together, rolls back duplicate occurrences, and denies
unapproved enrollment. Python consumes the existing timezone-aware
schedule and formats ledger amounts with exact currency precision. Proposal
SHA-256 `ade87317088f0db36eda2e8964d8a29fc7e3fc9980864d5e1673461968be2d91`.

## Frontend implementation on PR #20

The owner temporarily reassigned Claude's frontend work to Codex. Starting
candidate `0e6604d1df5a38db1a2338efbe58786476f6f11d` includes the approved
rebuild, shared motion and dialogs, responsive review fixes, pinned Settings,
passwordless onboarding, and skeleton/premium layout changes. Review compared
Claude-authored web and SwiftUI history (103 web and 25 Apple paths across
local refs) and the current component code, routes, tokens and regression
tests. Representative commits include `b23486a` (approved React rebuild),
`c6e18a8` (motion and shared controls), `ec5c480` (responsive corrections),
`f49e0d8` (pinned Settings), `381b07d` (onboarding and premium paper),
`938c5d8` (skeletons and layout) and `adce924` (SwiftUI baseline). Retain the four-tab dock, native dialog focus
management, typography, responsive shell and existing branding assets.
Claude did not author or independently review this checkpoint.

- [x] Connect searchable preferences for 249 countries and territories, 184 formatting languages and 178 currency codes, including exact draft display for the 165 currencies with ISO precision.
- [x] Connect complete private saves, idempotent retry across reload, revision recovery, and confirmed deletion.
- [x] Preserve complete account exports, including paged export and business profile, and restrict new schedules to complete sources.
- [x] Fix long-estimate printing. Standard and premium PDFs generated in Chromium each retained 50 synthetic line items, the exact server total and the final note across four pages, without editor controls.
- [ ] Verify affected browser journeys and exact-head CI. Independent review
  and separately authorized hosted acceptance remain required.

Provider activation, hosted acceptance with two real test accounts, independent
frontend and engineering review, localized interface copy beyond English,
real-device print acceptance and native build parity remain open. The web
uses the existing capability flags and exact Python totals. No change is
required to the API schema or database proposals for this web integration.

## Authorized source integration of the open draft stack

The owner authorized merging the twelve open drafts. The integration starts
at PR #20 `6c121e7e3179cc15a25eed4dcf226bda4b2fa678` against `main`
`a81c4ce3594f73f44ec7c3979f909ba897531b20`. Keep the deployment exclusion
and live feature gates intact. Separate authorized reviewer sessions are
examining frontend and engineering correctness. Fix and verify concrete
review findings before attempting the merge.

Preserve source branch history. #10, #11, #14, #15, #17 and #19 are already
ancestors of the candidate. Compare the recovered implementations of #6,
#7, #13, #16 and #18 before attaching their historical heads to the tested
integration. Verify exact resulting code and authorizations before changing
PR targets or merging. Record final GitHub merged states and Vercel alias
afterwards. Hosted data, provider activation, native build services and the
production release require separate superseding approval.

The inherited foundation (`#6`) has no unmatched non-merge patches. The
template and workspace changes in `#7` are provided by the current template
catalog, entitlement checks and responsive UI. Its missing historical
review note was restored. The obsolete single-file workspace layout was
replaced by the existing routed frontend. The `#13` native workflow is
represented by the current manual Apple verification and signing paths
with pinned Xcode and unsigned artifacts. The deployed `#16` onboarding,
branding and passwordless changes are in the consolidated application
with the upgraded design quota and policy. The `#18` rate-limit operator,
tests and guide match the historical blobs. Keep the consolidated
environment schema and global Vercel Git deployment exclusion.

The first independent review identified uncertain-save retry loss,
unsynchronized device deletion, sample and private workspace mixing,
stale capability fallback, draft discovery pagination, exact currency
precision, Unicode and printed tax presentation. The corrections journal
the pending request locally before sending it, reconcile it before
saving subsequent edits, remove the local draft before reporting deletion,
separate authenticated sample drafts, and paginate owner-bound records.
Printed estimates identify proposed dates, display terms and distinguish
tax included in a quoted price. Local browser verification covered the
lost response with intervening edits, invalid-total deletion, old draft
paging, sample workspace isolation, and mixed inclusive and exclusive
tax in standard and premium PDFs. The 31 affected browser cases passed
before the final paging and workspace assertions, which also passed in
the focused follow-up. Strict TypeScript and the build passed. The
tracked-text secret scan found one new candidate relative to the previous
baseline, an explicit synthetic mail-token test fixture.

Use the consolidation merge to bring the verified tree and original head
ancestry into main in one operation. Current GitHub main has no configured
branch rules. Keep exact-head CI and independent review for this merge,
and preserve the proposed required checks and reviewer requirements in the
release checklist. Source integration does not approve a deployment.

The follow-up review covered failed device persistence and the short
autosave window before switching workspaces. Both the first send and a
replay require a successful journal write. A signed-in workspace switch
saves pending edits immediately and stays in the active workspace if
the device write fails. The browser regression exercises both cases.


## Settings review draft update

The PR #22 policy response remains a public review draft. This slice
updates the API and Settings tests so the disclosures reflect the
complete-draft PDF path, the private summary, generic Aries help, and
the draft-only release. Preserve the three document identifiers and
consumer access. Controller details, applicable terms, operations
and counsel approval remain separate release gates.

## Provider transport verification

Supply one concrete HTTPS transport for the existing Gmail/Outlook token
and delivery adapters and the Maya sandbox inquiry interface. The transport
allows only the documented server endpoints, verifies TLS, bounds bodies
and time, and never follows redirects. Exercise each boundary with captured
connections. Hosted consent, token-vault provisioning, mail delivery and
live payment authorization remain separate.

## Durable payment portal links

On the existing integration candidate, implement a sandbox-gated portal
against the existing portal-link table and authoritative invoice balance
function. Scope link issuance and revocation to the verified workspace
manager and maintain idempotency across repeats. Keep token digests out of
public access, put the raw token in the URL fragment, and resolve it by JSON
body to avoid logging it in request paths. No checkout, provider operation
or change to payment state occurs in this slice. Use disposable SQL and
synthetic HTTP tests for permissions, expiry, revocation, balance and
workspace switching. Hosted activation still requires separate approval.


## Sandbox portal lookup limits

Extend the default-off portal on PR #22. Bound lookups across instances
with a fixed source budget and a per-link budget on recognized links.
Synthetic checks must prove rejects still consume admission, unknown
tokens cannot create unbounded keyed rows, and no lookup alters invoices,
allocations or provider state. Retain the held release gate for abuse testing
at the Vercel edge before any public activation.

## 19 December · DB1–DB3 checkpoint

Before commit on codex/reconcile-release-safety. Codex extended the SQL preflight and checksum coverage, added quota row identity, corrected the pending Settings proposal and exercised active, revoked, Free and expired access after it. PostgreSQL 17.12 synthetic clean and 019 restore passed, as did the legacy 009 path using the local socket option. 12 unittest cases and immutable SQL checks passed. See [database evidence](database-reconciliation.md) and [open work](feature-completion-matrix.md). No hosted SQL changes, activation, UI change or independent review. Next verify missed-date review, auth recovery and release controls.

## 19 December · worker checkpoint

Before commit and draft PR, Codex on a6f45884f970ff120ab29805c0daa5da4c57d752. DB4 restricts worker roles, JOB1 routes missed discoveries to existing review holds. Full chain inventory now 36. [Isolated tests](production-release-evidence.md) passed for worker and DB scope. No UI change. Confirm overview holds on devices, independent review, production-volume plans, dedicated monitor, backup rehearsal and approval before any activation. No deployment.

## 19 December · PRIV1 checkpoint before commit

Codex on #35 ccce670. Protect the existing personal download in Settings after subscription enforcement. No UI or payload changes. The original error, scoped privilege change, tests and rollout restrictions are in [database reconciliation](database-reconciliation.md). PostgreSQL 17.12 synthetic 009, 019 and clean checks passed. Require independent review of owner filters and PostgREST cache acceptance before any execution. No activation.
