# Master production release checklist

> **Owner decision, 13 December 2026.** Codex owns all Vayad implementation,
> including every responsibility previously assigned to Claude. This covers
> web, Apple and Android UI, design, motion, performance, testing, debugging,
> engineering, documentation and remaining work. No Claude or Opus session
> is required. Historical assignments and model requirements are superseded.
> Independent review, security and release approvals remain separate.
> See the [responsibility charter](../../AGENTS.md) and [current work record](claude-completion-record.md#13-december--codex-implementation-ownership).

Earlier branch names, role assignments and verification results below are historical. Retain the feature requirements and acceptance checks.

The December 9 engineering candidate was PR #24, stacked on PR #22. See the
PRs for exact heads and workflow URLs. PR #20 records the consolidated
foundation. Hosted database changes and application releases have separate
approval boundaries.

## December 9 master remediation

Baseline verified against `main` at `835fd04670e14c48c5388ab96f3320fdfbd3b9fb`, PR #22 at `79fb55508b52341fb4ccb055209fa92fb84686cd` and stacked PR #24 at `d451266484ca26d591c76de035fb01160fa5cbc4`. The production alias resolved to Vercel deployment `dpl_CzFbAAZVaJK9SGdqd3KC5qrLfd7F` at source `01410f0a2b33c5d3d168d1b06cf8ffcb4c26c265`. It reported draft-only. Supabase migration history ends at repository 019.

Vercel inventory confirmed production targets for `CRON_SECRET`, `VAYAD_RECURRING_DRAFTS_DATABASE_URL`, `VAYAD_COLLECTION_DATABASE_URL`, `VAYAD_OPENROUTER_API_KEY` and `VAYAD_DESIGN_QUOTA_DATABASE_URL`. `VAYAD_OPENROUTER_MODELS` targets Production and Preview. Credential values and connection strings were outside the metadata check. The production quota budget was unset and the reservation ledger was empty. No dedicated Group Collection login or its two environment settings appeared in the hosted inventory. PostgreSQL catalog checks confirmed the three dedicated logins and expected runner memberships. The heartbeat and recovery functions were absent.

- [x] Codex prepared and rehearsed collection heartbeat 020 and design recovery 021 on PostgreSQL 17.12. The populated-budget upgrade preserved the existing reservation. Concurrent receipts and recovery probes enforced the provider and account limits. The dedicated monitor failed on missing and stale heartbeats and recovered after an idle worker run over verified local TLS.
- [x] Codex added the opt-in daily recurring schedule (17:00 UTC) within Vercel Hobby limits. Tests verified request authentication, error redaction, TLS hostname checks and one draft created under two concurrent authenticated requests. The complete-draft upgrade path also preserved snapshot data in the recurring copy.
- [x] Codex rehearsed advisor hardening 022 on fresh and restored PostgreSQL. The event trigger still enabled RLS on a new public table after browser execute grants were revoked. Workspace isolation and the covered foreign keys passed tests.
- [ ] Hosted advisory checks still report password protection, overlapping policies and index findings. Apply 020–022 only after approved backup and release procedures, rerun the advisors and measure unused indexes against real workloads before considering removal.
- [ ] Codex owns all customer-facing changes, including the earlier work from PR #22. Track complete drafts, PDF, Home, five-destination automation, editable nodes and native presentation in the existing handoff.
- [ ] Release requires a fresh approved backup, independent review, exact-head CI, operational rehearsal and separate authorization. Use synthetic data and provider stubs in local tests.
- [ ] Accept the existing full draft, PDF and Home API contracts with two hosted accounts and multiple devices. The complete snapshot and summary schema proposals remain separately gated. Owner and Codex own hosted acceptance. Codex implements the user flows.
- [ ] Approve and test the separate preview Group Collection login, full browser lifecycle and a persistent worker host. Codex owns provider and operational acceptance. Codex also owns Studio, dialogs and client timeline integration.
- [ ] Owner and Codex need approved billing product details and store sandbox setup for verified subscriptions. Provider-backed mail, payments, disputes and refunds each need sandbox onboarding and evidence. Native signing and store submissions, regional legal approval, hosted authentication and operational alert routing are separate release gates.

Local verification includes 289 Python tests, 11 importer tests, strict mypy
and TypeScript, Ruff, the Vite production build, OpenAPI and generated contract
checks, and fresh and restored database checks with synthetic records. The
production build still reports a 680.71 kB main JavaScript chunk (199.06 kB gzip).
Codex owns client bundle and interaction improvements. The independent source reviewer reported no blocking findings and verified
Ruff, mypy, 45 worker and design tests, scheduler configuration and seven
direct recurring handler cases. The reviewer confirmed that migration 022
needs representative hosted index build and lock timing before approval.
See the PR for exact-head CI and browser evidence.

## Follow-up after PR #20

PR #20 merged into `main` at `3675123652dadb5b34629d6a3d227ca5670bdd26`.
[PR #22](https://github.com/nasrinaiv0/vayad/pull/22) tracks the customer-facing
candidate and [PR #24](https://github.com/nasrinaiv0/vayad/pull/24) tracks Group
Collection backend work including migrations 017–018. Preserve PR #23 as a
recovery reference. The [frontend requirements](claude-execution-handoff.md)
spells out the frontend acceptance needed across both active lanes. The
[Codex queue](codex-handoff.md) records owner and provider dependencies.

- [x] Repair Aries egress and replace process-local limiting with the shared PostgreSQL
  account quota, daily attempt cap and provider recovery circuit. All 27 Aries tests passed,
  including captured transport, default-off configuration, rejection and redacted errors.
- [x] Rehearse migration 010–016 plus the complete-draft and hardening proposals on a
  disposable PostgreSQL 17.12 restore from a synthetic 009 database. Verify same- and
  cross-account provider receipt races, concurrent draft writes, correction invariants and
  personal tenant/session boundaries.
- [x] Rerun the Android API-origin JVM test with JDK 21 and scoped fixtures. Capacitor
  web sync also passed. The unsigned Gradle workflow stopped before APK/AAB creation
  because the cached SDK does not register the `android-37.0` target. The approved
  SDK installation and device checks remain open. Apple requires its Xcode runner.
- [x] Confirm hosted migration history still maps through 009. Read-only advisers
  continue reporting executable security-definer functions, missing foreign-key
  indexes, overlapping permissive policies and leaked-password protection.
  Any hosted change requires the approved backup, restore and operator gate.
- [x] Run the existing Branding review on every PR update so the `source` and
  `original-assets` checks are available on backend and documentation changes.
  The read-only GitHub branch response reports `protected: false` on `main`.
  Detailed protection lookup returned HTTP 403 to the integration. A repository
  administrator must configure and verify the required checks and reviews.
- [x] Obtain a separate engineering review of the Aries source. The reviewer found
  a malformed-HTTP failure path, verified the redacted 503 fix at `d246639`,
  and ran 60 Aries/design tests. This review covers a draft update.
- [ ] Obtain emergency-change approval for an exact reviewed
  deployment with the new flag off. The latest Vercel alias check confirmed the older source.
  Follow the [Aries mitigation procedure](production-runbook.md). Verify no provider traffic and the on-device flow, then
  obtain separate model, quota, budget alert and disclosure acceptance before enablement.
- [ ] Reconcile hosted migration and security adviser history before approving a fresh encrypted
  production backup, isolated restore or any change to hosted data. The restore here used
  fictional fixtures.
- [ ] Preserve separate NO-GO decisions for new draft web promotion, full financial web, Apple
  and Android until their acceptance and owner approval are recorded.

- [x] Add authenticated complete-draft PDF export through the existing template
  API using exact draft totals. Tests cover legacy compatibility, discount and tax
  variants, a prepared PNG and Unicode multipage output. Verify web/native share
  before release. Browser print covers extra scripts and personalized vector layouts.
  [Complete-draft PDF contract](complete-draft-handoff.md#complete-draft-pdf-download)

- [x] Add the private personal draft summary contract. Synthetic PostgreSQL 17.12
  restore verifies owner/session separation, revision counting, exact provisional
  currencies, legacy counts, and rejection above the window cap.
- [ ] Apply and accept the separate summary SQL, set the feature flag only on the
  authorized release, and verify the typed Home presentation. [Runbook](production-runbook.md)

- [x] Verify the personal summary plan on a disposable 17.12 restore with
  50,000 synthetic rows spread across other accounts and 1,877 rows in the
  selected account. PostgreSQL used `invoice_drafts_owner_created`.
  One local RPC read took 11.5 ms. This check used legacy rows.
- [x] Supply checked Gmail/Outlook and Maya sandbox HTTPS transport.
  Synthetic tests cover verified host settings, no redirect, bounded reads,
  incomplete confirmations and ambiguous mail handling. [Worker runbook](collection-worker.md)
- [x] Add private Gmail and Outlook credential persistence using a workspace-,
  connection-, provider- and sender-bound encrypted envelope. Separate installer
  and delivery roles verify session and connection state. Disposable restore
  tests cover refresh contention, loss of authorization, and local revocation.
- [ ] Accept provider-backed mailbox identity, remote revocation, reconnect and
  approved sandbox delivery before enabling mail. [Worker runbook](collection-worker.md)

- [x] Implement sandbox-gated, manager-scoped durable invoice QR links using
  the existing portal table and ledger. Disposable restore tests cover amount
  projection, expiry, same-ID replay, revocation and role denial.
- [x] Enforce shared durable portal lookup limits across API instances.
  Tests cover the source and recognized-link budgets, no keyed rows for
  unknown tokens, and committed admission on 404 and 429. Two simultaneous
  sessions independently exercised the last source and per-link slots on
  disposable PostgreSQL 17.12.
- [ ] Accept the payer route, workspace authorization, edge abuse controls and
  provider sandbox reconciliation before any payment release.
  [Portal contract](collection-worker.md#sandbox-payment-portal-contract)

- [x] Establish an isolated Group Collection version, approval, discovery and control
  path. The [workflow contract](group-invoice-collection.md) describes the tests.
- [ ] Verify the five-destination Automation shell, provider dispatch, response intake,
  settlement cancellation, escalation and hosted worker readiness.

## Historical PR #20 baseline and integration decisions

- GitHub `main` was `a81c4ce3594f73f44ec7c3979f909ba897531b20`. PR #20
  was a draft at `2b630e60935108d00d0cc81f4dc4807a5825fa55` against
  `codex/backend-release-readiness`. The historical CI belongs to that old
  candidate. [PR #20](https://github.com/nasrinaiv0/vayad/pull/20) · [Historical exact-head CI](https://github.com/nasrinaiv0/vayad/actions/runs/47849159604)
- PRs #10, #11, #14, #15, #17 and #19 are ancestors. The exact #6 and #7
  heads are the merge results recorded by closed #8 and #9. Their functional
  successors are the integrated invoice foundation and template library. PR #13
  has the same `codemagic.yaml` as the candidate plus older snapshots of
  project configuration and guides. PR #18's operator tool, tests and guide
  match the candidate files. Preserve the published branches and use PR #20
  to review the combined result. [Pull requests](https://github.com/nasrinaiv0/vayad/pulls)
- Vercel production alias `vayad.nasrinai.com` serves deployment
  `dpl_5Spy8RPxvPDX1N9mybVLCbtkPd5G`, commit
  `938c5d87f57ac862ed4bb5f7375e580043ff170f` on PR #16. The integration
  preserves Claude’s published sign-in, iOS focus and loading-state work.
  The deployed source comparison differs in the generated TypeScript schema
  and Settings-specific tests. The candidate Vercel configuration disables
  Git-triggered deployment globally. A separate staging database still
  requires verification. [Production deployment](https://vercel.com/nasrinai-inc/vayad/5Spy8RPxvPDX1N9mybVLCbtkPd5G)
- Hosted Supabase reports PostgreSQL 17.12 and four history versions mapping
  to local migrations through 009. Business-profile assurance and complete
  snapshots are pending. Advisors confirmed effective browser EXECUTE grants
  on `rls_auto_enable()`, two SELECT policies on `workspace_clients`, three
  uncovered foreign keys and disabled leaked-password protection. The proposals
  preserve the RLS event trigger and the existing index set. [Release record](codex-readiness.md) · [Database linter](https://supabase.com/docs/guides/database/database-linter)
- Public GitHub rules lookup for main returned an empty ruleset list. The
  classic protection and protected environment settings require authenticated
  inspection. Proposed main controls are up-to-date branch, approvals from two
  independent maintainers, stale approval dismissal, conversation resolution,
  no force pushes, restricted bypass, and required `verify`,
  `draft-isolation`, `source`, and `original-assets` check contexts.
  Make the branding workflow run for all release PR updates before requiring
  its contexts. Configure CODEOWNERS with verified maintainers or review
  teams after the owner identifies them. Require manual production approval
  tied to exact commit and explicit release scope. [GitHub rulesets](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/about-rulesets)

## Release decisions

| Scope | Decision | Required evidence |
| --- | --- | --- |
| Draft-only web | **NO-GO for promoting this candidate** | Published exact head, required CI, independent engineering and design review, two-account authentication, MFA, fallback and authorized hosted acceptance. Complete-save claims require the reviewed database rollout and UI integration. |
| Full financial web | **NO-GO** | Draft gates, verified deployment rehearsal, qualified Philippine clearance, reviewed issuance, real provider sandbox reconciliation and reliable worker execution, followed by explicit approval. |
| Apple native | **NO-GO** | Xcode builds and tests on iPhone, iPad and macOS, native session acceptance, approved privacy materials, signed artifact and separate distribution approvals. |
| Android native | **NO-GO** | Buildable and verified Android client with approved application ID, secure auth integration, UI, signed artifact and current Play acceptance. |

## Outstanding work and accountable owners

| Severity / area | Root cause and affected paths | Owner and dependencies | Acceptance |
| --- | --- | --- | --- |
| P0 GitHub | PR #20 is merged. The active stack is #22 and #24. Branch-protection inspection is outside the integration's permission. [Workflows](../../.github/workflows/) | Repository admin and Codex | Confirm the exact head and successful checks for every new update. Record independent approvals and verify the branch rule configuration before merge authorization. |
| P0 Database | Hosted history ends at 019. The checklist above records 020–022. Complete storage remains a separate proposal. Production backup handling requires an approved private destination. [Migrations](../../supabase/migrations/) · [Proposals](../../supabase/proposals/) | Database owner and Codex | Produce fresh encrypted backup and isolate restore, record checksum and counts, compare platform history and grants, rehearse pending SQL, validate advisory results and approve forward recovery before rollout. |
| P0 Identity | Existing provider integration and synthetic session tests still need hosted acceptance and settings evidence. [Auth verifier](../../services/api/auth.py) · [Account UI](../../apps/web/src/features/account/) | Codex and owner-managed Supabase provider configuration | Two approved accounts demonstrate passwordless OTP/magic link, Google/Apple PKCE, session revocation and MFA, membership changes and access denial. Verify password grant settings and leaked-password protection or approved plan limitations. |
| P0 Drafts | Complete browser saves require the enabled private draft capability. Legacy records remain incomplete. The private backend supports revision-chain deletion and paged export behind a separate flag. [Draft API](../../services/api/personal_drafts.py) · [Integration requirements](complete-draft-handoff.md) | Codex and database owner | Two devices round-trip every supported field and reconcile edit races, restore legacy without inferred data, verify scoped deletion and larger exports, and rehearse retained backups and draft recovery. |
| P1 Issuance/accounting | Atomic private issuance and internal credit/void corrections are covered by disposable tests. Statutory credit-note documents, corrected-payment consumers and qualified market clearance remain outstanding. [Invoice repository](../../services/api/invoice_repository.py) · [Correction proposal](../../supabase/proposals/invoice-corrections.sql) | Codex, independent finance reviewer, Philippine CPA and counsel | Prove numbering and immutable replay, validated business/tax data, ledger balance invariants and approved correction history with concurrent attempts. Record clearance and explicit approval. |
| P1 Payments | Current payment state machine is an isolated emulator and SQL building blocks. PayMongo/Maya merchant routing, verified provider-specific ingress and settlement are incomplete. [Payments](../../services/api/payments.py) · [Schema](../../supabase/migrations/202612070001_automation.sql) | Codex and owner/provider sandbox onboarding | Hosted checkout and intended invoice/merchant QR, real signed event replay testing, atomic allocation including refunds/credits/disputes and settlement verification with synthetic provider transactions. |
| P1 Autopilot and mail | The candidate supports gated durable enrollment, audited workflow controls, and private OAuth state and token exchange. Encrypted credential storage is ready for isolated acceptance. Customer-facing activation, mailbox verification, worker hosting and provider acceptance remain open. [Enrollment](../../services/api/collection_enrollment.py) · [Worker and mail handoff](collection-worker.md) | Codex with owner-approved sandbox accounts and worker runtime | Verify verified policy installation and scheduling, bounded retries and dead letters, authorized token storage, ambiguous send holds, transactional cancellation after settlement, heartbeat and restart recovery. |
| P1 Aries | Quota is durable after migration 013. Paid routing is restricted to the approved, ordered model set. Shared attempt limit requires an approved cost ceiling and actual ZDR endpoint availability. [AI code](../../services/api/designs.py) · [Quota migration](../../supabase/migrations/202612070013_design_generation_quota.sql) | Codex and owner/provider review | Check both model IDs and live ZDR eligibility in an authorized sandbox, quantify cost bound, verify timeouts and budget alerts, and review exposure to data and consequential tools. |
| P2 Frontend | Codex prepared the local UI. Independent frontend review remains pending. [Integration requirements](complete-draft-handoff.md) | Codex and independent reviewer | Typed integration and browser/native contract tests against released API and protected fixtures, original visual matrix, export fidelity, accessibility and runtime performance. |
| P2 Startup intro | PR #22 missed an early dismissal while the intro loaded. The local cover now handles both a tap and the keyboard. [Intro source](../../apps/web/src/features/intro/Intro.tsx) | Codex and independent frontend reviewer | With delayed intro delivery, one tap or supported key dismisses either the cover or the loaded scene without reaching Home or breaking the existing 1.5-second assertion. Record exact-head CI and browser evidence. [Integration requirements](claude-execution-handoff.md#p2--startup-intro-accepts-taps-during-loading) |
| P3 Apple | Checked-in SwiftUI and manual Codemagic workflows have no new Xcode evidence. Native identity/session and draft contract parity are incomplete. [Apple guide](../../apps/apple/README.md) | Codex with macOS runner approval | Device-family and Mac tests with exact SHA and artifact checksums, Keychain/session recovery, deep links and packaged manifests, then approved signing. |
| P3 Android | Pinned Capacitor shell, approved Vayad assets, API origin checks, and native secure-storage bridge are in the candidate. SDK licensing and canonical platform installation block an exact local APK/AAB build. [Android guide](../../apps/android/README.md) | Codex and owner | Verify Play requirements, build APK/AAB from a licensed API 37 SDK, wire and test secure storage and app links on devices, verify API parity and offline recovery, and check Play disclosures and release approval. |
| P3 Compliance | Draft policies and rights intake need actual disclosure and operator evidence. [Philippines matrix](settings-ph-release.md) | Owner, privacy officer, counsel and Codex | Version approved policies, record tax and payment provider decisions, rehearse access/deletion, incident notification, store privacy and accessibility. |
| P4 Operations | No approved recovery exercise using production data, monitored worker host or alert evidence. [Runbook](production-runbook.md) | Owner/operations and Codex | Verify restore objectives, protected environment rollout, redacted latency/error monitoring, budget and worker alarms, synthetic load and rollback on a reviewed candidate. |

## Architecture and engineering decisions

- Keep FastAPI and PostgreSQL as the financial authority. The immutable
  personal draft API captures inputs and display state together and uses the
  existing Decimal invoice engine. SQL binds all revisions to an authorized
  account and arbitrates competing edits. Keeping the legacy projection
  preserves older routes and historical data. Live issuance remains a separate
  atomic transaction with an independently controlled market gate.
- Keep prepared private logo bytes inside the snapshot for cross-device
  replay and export. This introduces no external image fetch or new storage
  service. The file dimensions, accepted image format and snapshot bytes are
  bounded. Privileged jobs can copy the snapshot without accessing a new
  bucket or credentials. Individual draft retention and high-volume export
  still require separate acceptance.
- Keep provider and tenant admission gates at the service boundary.
  Design generation uses an already-committed durable reservation, explicit
  model allowlisting, zero-retention routing and a fixed outbound destination.
  The public OpenRouter catalog returned both approved IDs on 2026-12-07.
  Catalog membership does not establish that an eligible ZDR provider accepts
  the request. No paid inference was invoked. [OpenRouter public catalog](https://openrouter.ai/api/v1/models)
- Keep collection and recurring-draft workers on their existing queues.
  Require a dedicated PostgreSQL login and assume the existing scoped worker
  role for each transaction. Validate the worker credentials in approved
  isolated staging before scheduling.
  The private collection heartbeat records completed batches, including idle
  ones, and the worker stops before claiming jobs when the heartbeat permission
  is missing. Operations owns stale-heartbeat thresholds and alert routing.
  Delivery and payment jobs still require the provider acceptance and durable
  controls in the open-work table.
- Keep the Apple SwiftUI project and original identifiers. Release API origins
  use HTTPS and the URL session is ephemeral. The unsigned Apple and
  signed IPA workflows remain manual. Native UI and auth acceptance require
  independent review and actual platform validation.
- The existing React client assumes a same-origin backend and browser
  session storage. Android packaging needs an allowlisted native transport
  for the same API and Android Keystore-backed session storage before it can
  safely enable reusable UI. The inspected candidate has no Android source,
  Gradle configuration, verified application link or SDK build evidence.
  Android SDK documentation was reachable, while the Play target API page
  throttled this session. [Android command-line tools](https://developer.android.com/studio/command-line) · [Google Play target API](https://support.google.com/googleplay/android-developer/answer/11926878)

## Verification and performance

- Python 3.14.4 passed 164 tests and the importer/configuration suite passed
  11. Strict mypy, Ruff, strict
  TypeScript, the Vite production build, generated OpenAPI/TypeScript drift
  checks, and the original mascot motion assertions ran locally. Vite reported
  a 625 kB entry chunk and warnings from Lucide module directives.
- PostgreSQL 17.12 fresh installation through 016 passed the existing policy
  suites and races for automation claims, recovery, invoice issuance,
  recurring drafts, duplicate payment events and shared AI quota. A restored
  synthetic 009 baseline passed the hardening and snapshot upgrade, legacy
  record retention, RLS trigger behavior, two sessions and cross-tenant
  checks, competing revisions, MFA/revocation, export, complete recurring
  snapshots and the collection heartbeat tests.
- The synthetic restore dump SHA-256 was
  `cb8cb1f3c82f937eaa9e8d897783bc9d876375576ad02f8d07ecf55e04671976`.
  SQL proposal SHA-256 values are
  `898744dfa275e66f20a70a7c38db231433c1bae00cf145af0adb26be95e6ea3a`
  for advisor hardening,
  `8f0d59d0448ae32aa8d13ff1fb22b5d840e3d7a5215fc2e9d094793a0d6bd2b3`
  for complete draft storage, and
  `17fcec8a08e85ac1cde3daf1e4dc3c7f80c21f181fc7431d46816b8b305ab9b0`
  for the worker heartbeat.
- The Settings assurance proposal has SHA-256
  `ef91460fe33a1f77fba9300a54417090154232ffeb0a728b985185323f033c42`.
  Synthetic acceptance covers active, revoked and MFA sessions,
  cross-account Settings access, the database-assigned profile timestamp,
  and an export whose profile pushes the response over the limit.
- The market currency storage proposal has SHA-256
  `ffcf01d50a5efc043c1e097698edbd36f32ff368505061650e5dcb3b951cd30d`.
  It runs before the revised complete-draft storage proposal. Verify the
  complete editor and draft list accept expanded currencies before
  enabling the feature. Personalized draft PDFs use the same currency
  precision as the draft calculators. Issuance and payment acceptance remain separate.
- npm and Python dependency advisories returned zero known vulnerabilities
  at the time of the local check. CycloneDX output was generated for both.
  License metadata was present for 103 npm components and 61 Python
  distributions. This is an inventory for review. The tracked-file
  and reachable Git history scans with detect-secrets returned the same
  213 candidates across 95 commits. They resolved to test fixtures,
  digests, template identifiers and a documentation placeholder. The scan
  covered text diffs and skipped binary archive contents.
- Synthetic pricing load used one loopback Uvicorn worker with a 25-line
  fractional-quantity invoice. All 720 responses matched the expected
  totals. For 1, 12 and 32 concurrent clients, p95 was 8.3 ms, 49.9 ms and
  235.0 ms, and throughput was 233, 381 and 263 requests per second.
  Process start to readiness was 1.5 seconds on the loaded local machine.
  Hosted cold starts, database pool limits, production latency and
  queue capacity require separate observation.
