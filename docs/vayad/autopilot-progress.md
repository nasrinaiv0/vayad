# Vayad Autopilot — progress record and architecture decisions

> **Owner decision, 13 December 2026.** Codex owns all Vayad implementation,
> including every responsibility previously assigned to Claude. This covers
> web, Apple and Android UI, design, motion, performance, testing, debugging,
> engineering, documentation and remaining work. No Claude or Opus session
> is required. Historical assignments and model requirements are superseded.
> Independent review, security and release approvals remain separate.
> See the [responsibility charter](../../AGENTS.md) and [current work record](claude-completion-record.md#13-december--codex-implementation-ownership).

Earlier branch names, role assignments and verification results below are historical. Retain the feature requirements and acceptance checks.

Implementation lead: Claude Code (cloud session). Branch `claude/ecstatic-maxwell-bxz9xv`.
Inputs: [`master-handoff.md`](master-handoff.md) and [`autopilot-handover.md`](autopilot-handover.md).
This file is updated **before** each commit. Nothing here is a production approval.

## 0. Discovery (read-only, 2026-12-06 UTC)

| Item | Finding |
|---|---|
| Base | Audited PR #10 head `f7e684e7b1b18a53c307cb01ccddfd8bfa8cc9a5` (draft, base `feat/invoice-draft-foundation`). |
| Ancestry | #10's tree is a content superset of #6 (`783a6df`), #7 (`e64e865`) and #9 (`dc590fb`); those branches differ from #10 only by deletions plus merge commits. `docs/vayad-foundation-acceptance` holds one unique docs commit (`16cf17a`) not in #10. No branch was modified, closed or merged. |
| `main` | `ca32719` contains only docs + standalone branding studio, already integrated by #8. Recorded as an ancestor with `git merge -s ours` (tree identical to `f7e684e`) so this branch fast-forwards without force-push. |
| GOV-01 production discrepancy | **Confirmed.** Vercel `dpl_4H32Ui6SSJ96zRLv6uYAVLrkSXHH` (project `vayad`, team `nasrinai-inc`) is READY, `target: production`, built from `feat/production-integration` @ `f7e684e` (draft PR #10), aliased to `vayad.nasrinai.com` and `vayad.vercel.app`. `vercel.json` disables Git deployments for that branch, so this was most likely a manual/CLI deployment. No approval record was found in the repo. **No action taken**; owner decision required (keep, roll back, or record approval). |
| Push safety | This branch adds itself to `git.deploymentEnabled: false` in `vercel.json` before its first push, so Vercel will not build it. GitHub Actions on this public repository is free; workflow triggers were added for this branch to obtain exact-head CI without opening a PR. |
| Design references | All **94/94** original images recovered byte-exact from Git blobs listed in [`design-references/manifest.json`](design-references/manifest.json) (90/90 approved + 4 exploratory), each verified by SHA-256, Git blob SHA and byte length (`python3 tools/recover-design-references.py --verify-only --require-all` → exit 0). PNGs are **git-ignored** (public repo; owner has not authorised publishing them). |
| Provider docs | PayMongo, Google and Microsoft documentation hosts are blocked by this environment's network policy. Provider-specific endpoints/scopes in `services/api/mail.py` are marked **UNVERIFIED** and live adapters are hard-disabled (`LIVE_PROVIDERS_VERIFIED = False`). |

## 1. Architecture decision record

1. **Modular monolith, Python authoritative.** New modules under `services/api/`: `invoicing` (Decimal totals, issuance snapshot, derived statuses), `automation` (workflow grammar + schedule), `engine` (worker), `payments` (portal links, QR, webhooks, ledger), `mail` (rendering, adapters, OAuth), `auth` (JWT + membership), `demo` (fictional read model). No Node API, no microservice, no new paid infrastructure.
2. **PostgreSQL is the durable store** (`supabase/migrations/202612070001_automation.sql`): jobs, outbox, ledger, inbox, activity. Worker claims with `FOR UPDATE SKIP LOCKED` + lease. `services/api/store.py` is an in-memory transactional mirror with the same unique keys, used by the fake-clock acceptance tests. The worker runtime (where `run_due` executes on a schedule) is an **owner decision**: Vercel functions are not a durable worker.
3. **Workflow grammar is data.** Typed facts, fixed operators, IF / ELSE IF / ELSE per step, ≤12 steps, ≤6 clauses, ≤24 leaves, depth ≤4, hard cap 10 sends. No eval.
4. **Scheduling** stores IANA zone + local intent + UTC instant. DST gap → first valid minute after; fold → first occurrence. Quiet hours, business days, min spacing, missed-run grace are policy.
5. **Money** is integer minor units / `Decimal` with ROUND_HALF_UP per line step (gross, discount, tax). Currencies never summed together; aggregates group by currency.
6. **Evidence hierarchy.** Only signature-verified provider events or audited owner-recorded payments change the ledger. Client proof = `unverified`, pauses reminders, needs review. Email acceptance ≠ delivery ≠ read.
7. **Fail-closed flags.** `/api/v1/capabilities` reports issuance, live email, live payments, AI, voice and scan as `false`. The demo fixture endpoint is off unless `VAYAD_DEMO_FIXTURES=1` and never in Vercel production.

## 2. State machines

- Rule version: `draft → approved(active)`; immutable, id = digest. Material change ⇒ new version + new approval.
- Assignment: `active ⇄ paused` → `stopped | completed`. Auto-pause on dispute, proof pending, connection revoked/error. While paused, due jobs are **held** (not claimed); resuming skips only steps missed by more than the rule's grace. The owner can reject a proof (resumes if none pending) or clear a dispute (then resume). Workspace pause is the incident kill switch: due jobs skip with a reason.
- Job: `scheduled → leased → dispatch_pending → provider_accepted` | `retry_scheduled` (transport, ≤5, backoff+jitter, Retry-After) | `dead_letter` | `bounced` | `failed` | `unknown` (held for review) | `skipped` | `cancelled` | `completed` (non-send action).
- Payment: `pending → paid → refunded`; `failed`. Dispute flags invoice and pauses. Overpayment ⇒ credit allocation + review. Refund never restarts dunning.
- Invoice lifecycle (`draft/issued/void`), delivery and payment status are independent; overdue is derived.

## 3. Tenant permission matrix

| Action | owner | admin | member | viewer | client (portal link) | provider |
|---|---|---|---|---|---|---|
| Approve rule / assign / pause / change due date / revoke connection | ✔ | ✔ | ✘ | ✘ | ✘ | ✘ |
| Record owner-verified payment | ✔ | ✔ | ✘ | ✘ | ✘ | ✘ |
| View invoice in portal (minimal fields) | — | — | — | — | ✔ (unexpired, unrevoked) | — |
| Submit payment proof | — | — | — | — | ✔ (unverified) | — |
| Ledger-changing payment event | — | — | — | — | ✘ | ✔ signed, matching merchant/currency |

Enforced in `engine._require_role`, `payments.reconcile` (merchant + currency + reference) and SQL RLS via `vayad_private.is_member()`.

## 4. Slice status (updated per commit)

| Slice | Status | Evidence |
|---|---|---|
| 0 Reconciliation + references | DONE (read-only) | §0 |
| A Contracts/foundations | IMPLEMENTED, Python isolated-tested; migration applies cleanly on disposable PostgreSQL 16 together with the existing migrations and the existing isolation test; automation-specific SQL assertions (RLS, claim race) PENDING | `services/api/{invoicing,store,engine}.py`, `supabase/migrations/202612070001_automation.sql`, OpenAPI regenerated |
| B Connected accounts | PARTIAL: OAuth PKCE/state, adapters (fail-closed), fake provider | live OAuth blocked: provider apps, client ids, verified docs |
| C Rule builder + scheduler | IMPLEMENTED backend; frontend in progress | `test_automation.py` |
| D Payments + reconciliation | IMPLEMENTED with sandbox HMAC provider | PayMongo/Maya adapters blocked: merchant onboarding, docs |
| E CRM + dashboards | Backend read model (engine-simulated 6-month history) DONE; frontend REBUILT (see §7) | `services/api/demo.py`, `apps/web/src/**` |
| F Hardening + review | PENDING | |

## 5. Test evidence (local, this session)

- `uv run --locked pytest -q` → 46 passed (15 pre-existing + 31 new). Includes the non-negotiable scenario: due 2027-01-20, send 2027-01-17 09:00 Asia/Manila, follow-ups 19/20/23/27 Jan, stop + review when unpaid; plus payment-before-dispatch, payment-between-intent-and-dispatch, partial, overpaid, refund, dispute, proof, duplicate/forged/stale/wrong-merchant/wrong-currency webhooks, 4 concurrent workers, lease expiry after crash, ambiguous outcome, bounded transport retry, bounce suppression, revoked connection, due-date extension, pause/resume missed-run, cross-workspace denial, IF/ELSE + acknowledgment, business days, DST gap/fold, JWT `none`/HS256/wrong key/aud/iss/exp/revoked session, OAuth state CSRF/expiry/single-use, header injection.
- Mutation check: disabling the paid send-guard or dispatch recovery makes tests fail.
- `mypy --strict`, `ruff`, `pip-audit --strict` (after upgrading `pyjwt` to 2.15.1), `npm audit`: clean.

## 6. Known limits (not claimed as done)

No live email, OAuth app, payment provider, worker host, production DB migration, issuance, or AI provider. HTTP endpoints that need durable storage (webhook ingress, rule CRUD, portal) exist as domain functions + SQL schema, not yet as deployed routes, because the API has no server-side DB connection and must not use a service-role key in the browser. Legal/tax (BIR, Data Privacy Act) review outstanding.

## 7. Frontend rebuild (this branch)

Rebuilt against the 90 recovered originals plus the owner's later direction (dark reference board, Claude-style composer and icon-only dock, smooth text and rounded edges). Feature-sliced: `lib/` (format, api, router, preferences, draft, workspace, media), `components/ui/` (Dialog, primitives, SoftIcons), `shell/` (header, morphing composer, dock), `features/` (home, invoices, clients, templates, settings, help, account, assistant, search, share, automation). Strict TS, no `any`, runtime-validated API responses, server-authoritative totals, exact minor-unit formatting.

Screens: Home (period selector, KPI icon tiles, recent, upcoming automation, receivables), Invoices (search, sort, status chips with counts, overflow menu, desktop preview), Editor (Bill-to card + line-item dialogs, live preview, review/share/print/save), Invoice detail (paper, payment/delivery/automation timeline), Templates (existing entitlement-safe library + catalog-target hero), Clients (KPIs, two-amount rows, detail panel), Client detail (trend, tabs, certainty-labelled activity), Settings (grouped, searchable, real panels or "Soon"), Automation studio (IF/ELSE builder, server preview with local+UTC, dry run, gated enable), Help, centered Account switcher / AI assistant (offline rule-based, approve/decline) / Share / Search dialogs.

Shell: avatar header; composer pill morphs into a card on focus/typing (View Transitions, instant fallback); dock is icon-only with soft filled icons (home, two cards, stack, people), sliding spring pill and tap pop; all motion transform/opacity and disabled under reduced motion.

Local evidence: `npx playwright test` 44/44 pass (Chromium, axe WCAG 2.2 AA at 320/390/834/1440 in light and dark). Screenshots generated under `artifacts/` (git-ignored).

## 8. Continuation checklist (next session)

1. ~~Fix remaining browser tests~~ DONE: the composer test exposed a real bug (a View Transition on focus swallowed the first tap on "+" or a dock tab); replaced with GPU-only CSS keyframes and added a regression test. The private-draft test now closes the modal Review dialog before navigating.
2. Regenerate the 78 original-vs-actual screenshots (13 screens × 3 devices × 2 themes) with `artifacts` capture scripts; attach to PR; owner visual approval for new automation UI.
3. Template catalog: add category metadata (hotel, restaurant, retail, services) to drive the reference's category chips; keep free/premium entitlement tests.
4. DB: write `supabase/tests/automation.sql` (RLS cross-tenant, viewer limits, immutable snapshot/rule version, idempotency key, single allocation per payment, numbering) and a two-session `claim_jobs` race script; add to CI `draft-isolation`. Load the `supabase-postgres-best-practices` skill first; review `SECURITY DEFINER` helpers against it.
5. Bundle: lazy-load Settings/Automation studio and Supabase client to cut the 175 KB gzip JS.
6. Exact-head CI, then independent review (Claude Opus) of the final head; resolve findings.
7. Owner decisions still open: production alias serving draft PR #10; worker host; provider onboarding (Gmail/Outlook/PayMongo/Maya) and doc verification; legal/BIR review.
8. Supabase MCP: `.mcp.json` added (project scope). The owner must authenticate with `claude /mcp` in a regular terminal; the session connector lacks access to project `zeuvupohuhhmlwhcomnb`.

## 9. Native Apple app and owner direction (this session)

- Owner chose **SwiftUI multiplatform** for native UI on iPhone, iPad and Mac (over a Capacitor shell). Code in `apps/apple` (XcodeGen `project.yml`, Core + Features + XCTest). Same Python API; no on-device financial maths; demo fixture decoded in tests.
- Owner builds Apple apps with **Codemagic**: `codemagic.yaml` has manual-only workflows (`apple-verify`, `apple-testflight`); no triggers, so pushes never start paid builds. The app has **not been compiled** yet (no Xcode in this Linux session); the first `apple-verify` run is the compile gate.
- Web: motion system, Aries bot icon replacing sparkles, 0.5 px hairline borders, corner style setting (Default rounded, optional Squircle), toasts, offline banner, Ctrl/Cmd+K.

### Remaining before production (owner-gated items marked ★)
1. Run Codemagic `apple-verify` once; fix compile findings. ★ (starts Codemagic minutes)
2. SQL RLS / claim-race tests in CI; bundle splitting; independent review of the final head.
3. ★ Production alias currently serves draft PR #10; decide keep/rollback.
4. ★ Worker host, Supabase production migration with backup, provider onboarding (Gmail/Outlook/PayMongo/Maya), App Store Connect integration, legal/BIR/Data Privacy Act review, store privacy disclosures.

## 10. Tenant isolation and concurrency on disposable PostgreSQL (2026-12-06 UTC)

**Pre-commit record.** Actor: Claude Code (session model `claude-opus-5-5`, last served `claude-opus-5-5`). Branch `claude/ecstatic-maxwell-bxz9xv`, base `52a83a1af4c374d6fa98a1af41bdd8fad03b3e6e` (PR #11 head; its handoff snapshot pinned `c6e18a8`, superseded by `adce924`, `186e9f7`, `6aaa39a`, `52a83a1`). Objective: the P0 "disposable PostgreSQL tests cover cross-tenant RBAC, immutable revisions and sequences, event dedupe and two-session claim races" from the master handoff. Scope: `supabase/migrations/202612070001_automation.sql`, `supabase/tests/automation-tenancy.sql` (new), `supabase/tests/automation-race.sh`, CI loop. Assumption: the automation migration has only been applied to disposable databases, so it is corrected in place; production is untouched and live providers stay disabled.

Defects the new tests exposed (each fix was reverted once to confirm its test fails, then restored):

| Test | Defect on `52a83a1` | Fix |
|---|---|---|
| Worker writes with another workspace's ids | Jobs, workflows, payments, ledger rows, portal links, proofs, outbox and activity could point at a different workspace's invoice, client, rule, mailbox or payment | Every child row references its parent by `(workspace_id, id)` composite keys; FK indexes rebuilt as composites |
| Revoked member | The creator of a workspace client kept reading and editing it through the personal `read_clients`/`edit_clients` policies after removal or demotion | Personal policies apply to rows without a workspace only |
| Workspace creation | `insert` let a user create a workspace with no owner membership (unreadable) | `vayad_private.create_workspace(name, timezone)` creates workspace + owner atomically; direct insert revoked; time zone validated |
| Numbering past 9999 | `lpad(…, 4)` truncated INV-10000 to INV-1000 (also found by the review) | Pad to at least four digits, never truncate |
| Header injection | Workspace and client names/emails accepted CR/LF (review finding) | Control characters rejected (`NOT VALID` on the existing client table) |
| Ledger / retention | Worker could edit ledger rows; issued invoices could be deleted | Append-only trigger on `payment_allocations`; delete refused on `invoices` |

Two-session concurrency (`supabase/tests/automation-race.sh`), each with a lock-wait handshake rather than timing: due-job claim (40 jobs), expired-lease recovery (12 leased + 8 `dispatch_pending`, which stay `dispatch_pending`), concurrent numbering (2 × 25 → exactly INV-0001…INV-0050; a rolled-back allocation is reused, so no gap), and the same webhook event delivered twice at once (one event, one allocation, credited once). Mutations caught: claim without row locks (25 duplicates), unlocked numbering (26 distinct of 50), no event key.

Commands (fresh PostgreSQL 16 cluster per run, CI file order): `bootstrap.sql` → migrations → `personal-drafts.sql` → `automation.sql` → `automation-tenancy.sql` → `automation-race.sh`. All passed locally.

Independent review record: the review of `f7e684e..adce924` ran as a read-only subagent of this session on the same model. Under CLAUDE.md it does **not** satisfy the separate-session independent-review gate; its 10 findings are being fixed and need confirmation by a separate reviewer session.

Remaining for this P0: an atomic `issue_invoice` that issues and numbers on the server boundary only (today `allocate_invoice_number` is callable by owners directly, so numbers can be skipped), same-draft concurrent issuance, and the Python durable repository on these tables.

**Post-commit (`6160332f`).** Exact-head Actions green for both `verify` and `draft-isolation` on push and pull request: [run 47710840463](https://github.com/nasrinaiv0/vayad/actions/runs/47710840463), [run 47710835911](https://github.com/nasrinaiv0/vayad/actions/runs/47710835911). Next: the review findings below.

## 11. Independent-review findings (2026-12-06 UTC)

**Pre-commit record.** Actor: Claude Code (`claude-opus-5-5`). Base `6160332` (green). Scope: `services/api/{engine,payments,store}.py`, `services/api/tests/test_review_findings.py` (new), the automation migration's `claim_jobs` and lease CHECK, `supabase/tests/automation.sql`, `apps/web/src/{lib/draft.tsx,features/settings/Settings.tsx,features/account/AccountDialog.tsx}`, one browser test, `apps/apple/Vayad/Core/Money.swift` plus an XCTest. Each finding was reproduced against the code first. Every new Python and browser test fails on the previous code; the SQL changes were mutation-checked.

| # | Finding (reviewer severity) | Resolution |
|---|---|---|
| 1 | One raising job stops the worker for all workspaces (High) | `run_due` isolates each job: it fails for owner review before dispatch, or is held `unknown` after dispatch (never re-sent); control characters rejected in SQL |
| 2 | Refunding only the overpaid part reversed applied money (High) | Refunds consume held credit first (`excess_minor` on the refund row), then reverse applied money; over-refunds go to review |
| 3 | Pause skipped due jobs, so resume-within-grace never sent; proof/dispute blocked forever (Medium) | Paused workflows hold jobs (Python claim and SQL `claim_jobs`); `resume_workflow` applies grace; new owner-only `reject_proof` and `clear_dispute` |
| 4 | `lpad` truncation past INV-9999 (Medium) | Fixed in §10 |
| 5 | Acknowledgment skipped opt-out/suppression and reopened the workflow (Medium) | Acknowledgment has its own recipient and mailbox checks; the workflow stays `completed/paid` |
| 6 | Unbounded `not_found` retries; leases left on finished jobs (Medium) | Same five-attempt cap; leases released on every exit; the store now enforces the SQL CHECKs on commit, and SQL requires lease owner and expiry together |
| 7 | Another account's draft visible on a shared browser (Medium) | Sign-out clears the account's draft; export and storage panel cover the current account only; copy corrected |
| 8 | Payments on void invoices applied (Low/Medium) | Routed to review, never applied |
| 9 | Malformed signature headers raised 500-class errors (Low) | ASCII-only timestamp and hex signature; overflow mapped to `SignatureError` |
| 10 | Swift dates a day early west of UTC (Low) | Calendar days formatted in UTC; XCTest across four zones (compiles only on Codemagic) |
| — | Workspace without owner; `edit_clients` after removal (read-only notes) | Fixed in §10 |

Also: `record_owner_payment` now checks owner/admin membership (test added).

Commands: `uv run --locked pytest -q` → 59 passed; `uv run --locked mypy` and `ruff check services/api` clean; `npx tsc --noEmit` clean; `npx playwright test` → 46 passed (Chromium + axe); SQL suites and the four-scenario concurrency script pass on a fresh PostgreSQL 16 cluster. Demo output is byte-identical to the Swift fixture. Not run: the Swift build (no Xcode here; first Codemagic `apple-verify` is owner-gated).

Remaining: a separate-session independent re-review of these fixes; atomic server-side issuance; durable repository and worker host; provider onboarding; owner visual approval; legal review.

**Post-commit (`f4fe614`).** Exact-head Actions green for `verify` and `draft-isolation` on push and pull request: [run 47711802733](https://github.com/nasrinaiv0/vayad/actions/runs/47711802733), [run 47711798587](https://github.com/nasrinaiv0/vayad/actions/runs/47711798587).

## 12. Ownership charter adopted on this branch (2026-12-07 Asia/Manila)

**Pre-commit record.** Actor: Claude Code (`claude-opus-5-5`). Base `f4fe61441a276c6fca3f98e0665b67b0ab147908`. Owner merged [PR #12](https://github.com/nasrinaiv0/vayad/pull/12) into `main` at `a81c4ce` (22:44 UTC): root `AGENTS.md` charter and `CLAUDE.md`. Owner instructed this session to (1) copy both files into PR #11 unchanged and (2) hand the backend commits to Codex. Scope: `AGENTS.md` and `CLAUDE.md`, byte-identical to `a81c4ce` (the previous three-line branch `AGENTS.md` is preserved verbatim inside the charter's "Preserved existing implementation-branch guidance"). `README.md`, `frontend-quality.md` and `vercel.json` updates on `main` arrive with the eventual base update; `vercel.json` differs between `main` and this branch and must be reconciled then.

Routing under the charter:

| Work | Owner | State |
|---|---|---|
| `6160332` migration hardening, tenancy and concurrency SQL tests | Codex (migrations, tenant isolation) | Authored by Claude at the owner's request before the charter merged; **needs Codex review** |
| `f4fe614` engine, ledger and webhook fixes (`services/api`), `claim_jobs`, lease CHECK | Codex (backend, financial, security) | Same; **needs Codex review** |
| `f4fe614` device-draft privacy fix, storage/export copy (`apps/web`) | Claude | Done; browser test added |
| `f4fe614` Swift calendar-day formatting (`Money.swift`) | Claude (native UI) with Codex build | Not compiled; first Codemagic `apple-verify` run (PR #13, Codex) is the compile gate |
| Atomic server-side issuance, durable repository, worker host, provider adapters | Codex | Not started by Claude; stopped here |
| 78 original-vs-runtime comparisons, accessibility, motion and frontend performance | Claude | Next |

Production check (read-only): merging PR #12 created no Vercel deployment; production remains `dpl_4H32Ui6SSJ96zRLv6uYAVLrkSXHH` on draft #10's `f7e684e`.

## 13. Original-vs-runtime visual audit, tablet splits and Nunito (2026-12-07, Claude lane)

**Pre-commit record.** Actor: Claude Code (`claude-opus-5-5`). Base `175ef08cac160695ea37a9ec8e76a38ea186f45f` (CI green). Owner direction this session: "use nunito as default font for vayad", then "continue". Scope is frontend only: `apps/web/src/{styles/*.css,components/ui/primitives.tsx,lib/media.ts,main.tsx}`, `package.json`/`package-lock.json` (font package), new `apps/web/tests/responsive-fidelity.spec.ts`, and two local review tools: `tools/capture-runtime-screens.mjs` and `tools/compose-design-comparison.py`.

**Coordination with Codex.** PR #14 (`56b28f1`) and PR #15 (`5adca78`) are stacked on this branch and change some of the same frontend files. To avoid overlapping edits, this change keeps `WIDE` and `.desk-only-block` by name (#15's print rule uses the class), adds tests in a new spec file rather than `layout-regression.spec.ts`, and leaves `Settings.tsx` untouched. A trial merge of this change with `origin/codex/workspace-settings` applied with **no conflicts**. Follow-ups for Codex in #15:
- #15's display-font option reads "Geist"; the default is now Nunito, so the label (and optionally the stored value `geist`) should change.
- The licences row "Geist & Geist Mono" should read "Nunito, Geist Mono (SIL OFL 1.1)".

**Audit method.** All 78 per-screen originals (13 screens × phone 390×844, tablet 834×1194, desktop 1440×1024 × light/dark) were paired with runtime captures. Captures use the same viewport, theme and reference state: the assistant dialog over Home, the share sheet, the account switcher, a selected template and a seeded fictional draft. Outputs (`artifacts/compare/`) stay local and git-ignored, because the originals are private.

| Found in the comparison | Fix | Guard |
|---|---|---|
| Tablet Home KPI amounts truncated ("₱284,…", "₱32,5…"); also at 320 px Clients and 1024 px Home | KPI sizing follows the KPI grid's own width (container queries). The amount's size is solved from column width and character count; labels may ellipsize, amounts never | `KPI amounts are never truncated` at 320/360/390/430/600/834/1024/1440 |
| Tablet Invoices, Clients and editor were single-column; the 834 px originals pair list + preview and form + live preview | Split layouts from 768 px (`WIDE`); detail screens stay single-column as in the originals | `tablet shows list-and-preview splits`; `phones keep one column` |
| Narrow paper previews broke amounts across lines ("₱12,000.0 / 0") | The amount column sizes to its content and never breaks; descriptions wrap | `invoice paper amounts never wrap` at 5 widths |
| Help showed 2 columns on tablet and 4 on desktop; the originals show 3 | 3 columns from 600 px | Visual |
| Scrollable filter chips gave no sign of more off-screen | Scroll-linked edge fade (CSS scroll timeline; no timed motion) | Visual |

**Nunito.** `@fontsource-variable/nunito@5.3.1` (OFL 1.1) replaces Geist as `--font-sans`; Geist Mono stays for codes and metadata, and the unused Geist sans dependency is removed. Checked with fontTools: Latin digits all have one advance width (600/1000), so amounts align without `tnum`; ₱ is in the Latin-ext subset. A test asserts the computed family and that the face is loaded. The Latin font file is 39 KB, loaded with `font-display: swap`.

**Intended differences left for owner visual approval:** the icon-only dock, the Claude-style composer and the Aries assistant icon (owner direction); the Home title "Home" vs "Overview"; Templates using the entitlement-safe library and preview rather than the original "Template preview" page with "Use template"/"Customize design"; and branded share targets.

Commands: `npx tsc --noEmit` clean; `npx playwright test` → **62 passed** (46 + 16 new); `npm run build` OK (main JS 171.3 KB gzip); trial merge with #15 clean. No backend, SQL or native files changed.

## 14. Passwordless sign-in, onboarding and premium invoice designs (2026-12-07)

**Owner direction (this session):** "you build everything today and i grant you to handle everything and forget codex for now only". Claude therefore implemented backend, database and frontend parts that the charter assigns to Codex; Codex review remains advisable when Codex resumes. Earlier owner choices: Google, Apple and email sign-in with no password; onboarding asks business or personal, collects the business profile, offers clients now or later; an OpenRouter model generates an **empty** premium design while Vayad prints all details. Claude's call (unanswered question, owner delegated): the logo is placed by Vayad and never sent; the designer receives only category, use, style and up to three logo colours.

**Base:** `codex/workspace-settings` @ `5adca78` (draft PR #15, currently served by production) + full-screen Settings (`f49e0d8`) + PR #11 `ec5c480` (Nunito and layout fixes, merged cleanly). Branch `claude/onboarding-premium-templates`, excluded from Git deployments.

| Area | Change |
|---|---|
| Sign-in | `privateWorkspace.ts`: Apple/Google OAuth (PKCE) and emailed code + link (`signInWithOtp`/`verifyOtp`); the returning `?code=` is exchanged once at start-up and removed from the URL; failures are announced. Password sign-in removed. |
| Onboarding | `#welcome` full-screen flow (business/personal → details with logo, type, category, contacts, address, TIN, optional bank → clients or "choose later" → design). Opens once per session after a first sign-in without a profile; Settings › Account reopens it; closing returns to the previous screen. |
| Profiles | `business_profiles` table (owner-only RLS, bounded JSON) + device copy; `parseProfile` validates every field. |
| Designs | `services/api/designs.py`: strict `TemplateSpec` (palette slots, layout/ornament/typography enums, ≤24 bounded vector paths in fixed zones), built-in 8-design premium collection, OpenRouter adapter (server key, `json_object`, validation, fallback, 6/hour per signed-in user). `POST /api/v1/designs/generate`. |
| Rendering | `PremiumInvoice` (lazy): A4 page with vector bands, foil gradients and ornaments; Vayad prints every field; contrast-derived band text; Cinzel and Playfair Display (OFL) loaded only with the design. The editor preview, review and print use the chosen design for the owner's own invoices (demo stays standard). |
| Fonts | Settings font choice relabelled Nunito (stored `geist` values migrate); licences row updated. |

**Tests:** pytest 86 (9 new for designs: request privacy, invalid-output rejection, fallbacks, limiter, path bounds, collection coverage); SQL suites on fresh PostgreSQL 16 incl. new `business-profiles.sql` (mutation-checked); Playwright **83 passed** incl. new `onboarding.spec.ts` (sign-in options and PKCE, failed redirect, full business onboarding asserting the exact design request and saved profile, guest personal flow, title clearance across designs) and `settings-fullscreen.spec.ts`. Five existing tests were adapted to passwordless sign-in and four to full-screen Settings (they now leave Settings by its back button; no assertion removed). `tsc`, mypy, ruff, contract regeneration clean; build: Onboarding 3.9 KB and PremiumInvoice 3.2 KB gzip as lazy chunks, main 178.4 KB gzip.

**Owner steps** (see `docs/vayad/sign-in-and-designs.md`): Supabase redirect URLs, email template with `{{ .Token }}`, Google OAuth client, Apple Services ID and key, OpenRouter key and model in server env, apply the `business_profiles` migration with a backup. Not done: native SwiftUI sign-in, live OpenRouter test (this sandbox cannot reach openrouter.ai), deployment.

## 15. Production deployment (2026-12-07, owner-authorised)

Owner: "deploy them to production now", then "continue until we reach production release". Pre-flight found that production's CSP (`img-src 'self' blob:`) would block the `data:` logo images used by onboarding and premium invoices; fixed in `7d07d4c` (object URLs) with a test guard. Deployed `7d07d4c` with `target: production` via the Vercel API: `dpl_APXRxhHwDWMDS6gFkyxwVJz1oWF7`, READY, aliases `vayad.nasrinai.com` and `vayad.vercel.app`. Smoke: `/api/v1/health` 200 (`draft-only`), HTML serves the new bundle with the production CSP. Exact-head CI on `7d07d4c`: `verify`, `draft-isolation` and Vercel checks green. **Rollback target:** `dpl_8cY2wLEevnuoi9o7oXiJwCPfJQNf` (#15 `5adca78`).

Remaining release gates:
- Owner: Supabase redirect URLs and OTP email template, Google and Apple providers, OpenRouter key and model in Vercel env, and the `business_profiles` migration. The Supabase management API rejects this session's credential, so Claude cannot apply it.
- Independent review: separate session `session_01CZKR1TuX2b2fonfWStMLw3` running.
- Codex review of the backend and database parts when Codex resumes.
- Legal and BIR review.
- Native app sign-in.

**Update (2026-12-07):** the owner reports `202612070009_business_profiles.sql` applied to production (`zeuvupohuhhmlwhcomnb`). Claude could not verify it independently (no access to that project from this session); the owner was given a check query expecting RLS on, 4 policies and no anon read.

## 16. Review fixes, shell polish, startup intro and one-screen onboarding (2026-12-07, owner-directed)

Owner requests this round: smaller dock pill; transparent frosted bar (no line above the composer, pill and composer otherwise unchanged); composer 20% shorter that lifts onto the keyboard on tap; subtle (~20%) refraction on the active pill only, native system glass for the Apple app; fix mascot placement; an original startup (not a copy of the shared reference video) with Aries centred on the Vayad logo and the logos of the channels Vayad reminds through zooming in one by one around them (no ring); one-screen onboarding steps with a fixed floating Continue button, mascot motion, sound, 3D, loading and celebration effects; latest channel icons (owner supplied Microsoft's 2025 Outlook icon).

| Area | Change |
|---|---|
| Independent review (session `session_01CZKR1TuX2b2fonfWStMLw3`) | All confirmed findings fixed test-first: CSP-safe logo colour sampling (`createImageBitmap` on the stored PNG); business profile removed on sign-out and Clear data, counted in Storage and device export; onboarding waits for the saved profile (no blank overwrite on reload); first-run offer guarded in memory; device-only save reported by toast; PNG-only picker; expired email links (`#error=…otp_expired`) handled; "Due on receipt" and "—" for empty dates on premium invoices; browser `isTemplateSpec` mirrors the server enums; OpenRouter falls back on any transport error, 25 s timeout under a 30 s `maxDuration`; gallery is a single-tab-stop radiogroup with arrow keys and no block content inside buttons. |
| Shell | Dock pill 64×40 (hit area unchanged); bar background transparent with a two-layer progressive frost that starts behind the composer; composer 48 px (40 px buttons, 44 px hit areas); `useKeyboardInset` lifts the composer onto the on-screen keyboard as soon as it opens and hides the dock meanwhile; active pill ~20% glass (lens highlight, rim, Chromium-only SVG displacement, CSS layer elsewhere, solid under reduced transparency / Glass off). |
| Mascot | Global `[hidden] { display: none !important }`: the rig's still image and canvas were both visible (duplicated Aries, 44×95 avatar). Home welcome card places Aries beside the heading on phones and next to the copy on wider screens. `Aries` takes a `motion` prop (approved rig motions only; art untouched). |
| Startup intro | `features/intro`: Vayad logo rises from depth, Aries pops in front, ten channel logos zoom in one by one around them with a halo pulse (black in light, yellow in dark), wordmark and "Channel automations are rolling out" (Gmail/Outlook adapters exist but live sending is off; the others are planned) — no integration is implied as live. Once per session, tap/key to skip, shortened under reduced motion, Settings › Motion & sound › Startup animation. |
| Channel logos | Generated by `tools/generate-channel-logos.py` from current artwork: `@iconify-json/logos` 1.2.21 and `simple-icons` 16.40.0 (CC0-1.0; Facebook/Messenger in Meta's current #0866FF), Outlook from the owner-supplied 2025 icon (`public/brands/outlook-2025.webp`, 128 px, same origin for the CSP). Threads and the Instagram glyph follow the theme (black/white). Trademarks remain their owners'. |
| Onboarding | Split so no step scrolls: use → identity → contact → finishing touches (business) → payment → clients → design → done. Fixed floating Continue (same size and position on every step, above safe area and keyboard). Aries stage with per-step rig motion, reactions, pointer 3D tilt; directional 3D step transitions; design loading sheets with status lines; completion with confetti, burst ring, drawn check and the chosen design dealt in 3D. Found and fixed: `.view` kept an identity transform after its entrance (`fill-mode: both`), making it the containing block for every `position: fixed` descendant. |
| Sound | `lib/sound.ts`: Web Audio cues synthesised on the device (no files), quiet, only after a user gesture, off via Settings › Motion & sound › Sound effects. |
| Apple app | `UIDesignRequiresCompatibility: false` keeps iOS's system Liquid Glass on the native `TabView`; not built here (no Xcode; Codemagic stays manual). |

**Tests:** Playwright **101 passed** (full suite, final code). New: `onboarding-hardening.spec.ts` (7), `composer-keyboard.spec.ts` (3), `startup-and-onboarding-layout.spec.ts` (intro centring, ten channels, once per session, tap-to-skip never reaching the app, Settings toggles, one-screen steps with an unmoving Continue at 320×568 / 390×844 / 834×1194 / 1440×900, single Aries), 2 layout-regression tests (frost layers, pill glass). Existing onboarding tests follow the new steps (no assertion removed); two timing fixes in tests (wait for the persisted session cookie before reload; measure dialog contrast after its entrance animation). Suites set the intro preference off by default (`playwright.config.ts` storage state). pytest 89 (+3 transport fallbacks), mypy, ruff (`services/api`), `tsc` clean. Build: main bundle 177.9 KB gzip (intro scene lazy, 6.6 KB, fetched only when it plays). Also fixed: item detail text on premium invoices used opacity and fell to 4.15:1 on zebra rows; now a solid mix above 4.5:1.

**Not verified here:** iOS keyboard behaviour and Liquid Glass on a real device; sounds on hardware; the Apple app build. The intro states channel automations are "rolling out" because live Gmail/Outlook sending is still disabled pending provider approval.

## Group invoice collection (Codex, 2026-12-08 UTC)

Backend implementation starts from PR #20 merge `3675123652dadb5b34629d6a3d227ca5670bdd26`.
See [Group invoice collection](group-invoice-collection.md) for the baseline,
database and API changes, Claude Opus handoff, verification and release limits.
The change adds a new draft template and durable day-7 and day-30 client timeline
checks without changing previously approved policies.

## Durable isolated Group Collection — 2026-12-09

PR #24 extends the existing rule evaluator, queue and checkpoint worker. This slice
adds separate workflow revisions, approval and lifecycle commands, a workspace
overview, automatic due-in-three-days enrollment and a database-fenced scope recheck.
See the [Group Collection contract, verification and open gates](group-invoice-collection.md).

The two owner reference diagrams confirm the shared FastAPI, PostgreSQL and
durable worker boundaries. PayMongo signature verification and captured Maya
inquiries now feed an isolated checkout settlement transaction. It records
partial and full balances, preserves excess for review, and stops only jobs
that have not dispatched. External delivery and deployment remain gated.

## Delivery and payment checks from 7faf1e19

Codex owns the Python runner and public web balance view on
`codex/automation-delivery-readiness`. Checked the merged work on #11, #27,
#39, #51 and #60 and the separate release checks on #65. First exercise
Gmail and Outlook partial replies, mailbox renewal and the invoice balance
changing during a read. Preserve the existing lease, retry and uncertain
send rules. Then exercise the existing sandbox portal URL, expired links,
client isolation and exact minor units in local browser tests. Use synthetic
data and provider doubles only. No release, live credential, migration,
payment, mailbox or scheduler changes are authorized.

Codex, 28 December 2026. The runner now requires a valid, matching balance
before reading the mailbox and rechecks it just before claiming the send.
An unreadable or changed invoice uses the existing one-hour retry. This
also holds old unnumbered or archived invoices the SQL reader cannot match.
A paid invoice pauses. A newer payment committed after the last read can
still race dispatch. A database-level claim tied to the payment record
remains open. An incomplete Gmail or Outlook search pauses for review.
A changed mailbox during renewal stops the send. Gmail requires an ID in
a bounded, complete receipt. Outlook 202 still means provider acceptance.
Neither receipt proves delivery to the recipient. Unknown results keep
their claim. No live delivery or bounce callbacks were exercised.

The synthetic tests reproduced 22 failures in the runner and mailbox
searches and six in Gmail receipt handling before implementation. After
the fixes 224 tests passed across the runner, mailbox, email adapters,
automation, portal, payment review, Maya and PayMongo suites. One
Starlette test client deprecation warning. Strict mypy and Ruff passed.

### Sandbox balance page, 28 December 2026

Codex extended 30ed3bbc with the missing client view of the existing
`/api/v1/payment-portal/lookup` response. The Vercel rewrite for `/pay`
serves the web entry. The client page consumes and clears the capability
fragment, opens outside the account and sends only a credential-free
lookup. It accepts positive minor-unit strings up to the API's 14-digit
limit, formats them with the currency catalog and removes expired data.
The production API gate remains closed. No payment is collected.

The revoked-link check failed on the old page. Codex checked the new
page in local Chromium with synthetic PHP and JPY balances, a narrow
320-pixel viewport, reload after removing the token, server refusal,
retry, malformed amounts and expiry. TypeScript and the production web
build passed with existing bundler directive warnings. No hosted provider,
live customer, native device, other browser, reference image comparison
or live portal was checked. Approval is still needed for production
payments and release. A merge would deploy the web change and build a
signed Android bundle.
