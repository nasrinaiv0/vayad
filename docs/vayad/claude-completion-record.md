# Claude frontend completion record

Owner directive "Master frontend engineering, completion and production readiness" (8 December 2026).
This is the living execution register for Claude's lane. It records what is verified, what is only
implemented, and what is blocked, with the accountable owner. A requirement is **not** complete because
code exists: each "verified" row names its evidence.

- **Executor:** Claude Code, configured and last served model `claude-opus-5-5` (Opus 5.5), session
  `session_01CZKR1RzmF37Vo7T2ziL9YX`. No other model is claimed.
- **Baseline:** `main` at `3675123652dadb5b34629d6a3d227ca5670bdd26` (merge of PR #20, which carried all twelve
  open draft PRs). Exact-head CI on that commit: Invoice foundation `verify` and `draft-isolation` passed
  ([run 47964722912](https://github.com/nasrinaiv0/vayad/actions/runs/47964722912)).
- **Branch:** `claude/final-frontend-production-readiness`. Draft PR only; no merge, deploy, migration,
  provider activation, signing or publication is part of this work.
- **Deployment safeguard checked before pushing:** `vercel.json` sets `git.deploymentEnabled: false`, so a push
  or merge creates no Vercel deployment. Production continues to serve `938c5d87f57ac862ed4bb5f7375e580043ff170f`.
- **Duplicate-engine note:** Codex implemented the complete-draft web integration on PR #20 in parallel with
  Claude's branch `claude/complete-draft-integration` (`a986ce8`). Only Codex's version was merged; Claude's
  branch is retained, unmerged, as a reference so the app keeps one draft-cloud engine.

## Status key

`Verified` (evidence named) · `Implemented, unverified` · `Partial` · `Missing` · `Blocked: backend` ·
`Blocked: owner` · `Blocked: infrastructure`

## Baseline checks on `3675123` (local, this session)

| Check | Result |
| --- | --- |
| `npm ci --ignore-scripts` | passed |
| `npm run typecheck` | passed |
| `uv run --locked pytest -q` | 198 passed |
| `uv run --locked mypy` | no issues in 52 source files |
| `uv run --locked ruff check services/api` | all checks passed |
| `npm audit` | 0 vulnerabilities |
| Design references `tools/recover-design-references.py --verify-only --require-approved` | approved 90/90, inventory 94/94, invalid 0 (private PNGs stay git-ignored, never committed) |

## Screen families (13 approved)

See [visual acceptance](#visual-acceptance) for the per-viewport/theme evidence.

| # | Screen | Route | Status | Notes |
| --- | --- | --- | --- | --- |
| 1 | Home dashboard | `#home` | Implemented, sweep-verified | Sample data is labelled fictional; personal workspace shows honest empty state when no live aggregates exist (Codex aggregate API pending for live figures). |
| 2 | Invoice list | `#invoices` | Implemented, sweep-verified | Saved private drafts list, legacy label, pagination by API. |
| 3 | Invoice details | `#invoices/{id}` | Implemented, sweep-verified | Payment, delivery and automation evidence are separated; print is labelled "Save as PDF or print". |
| 4 | Invoice editor | `#invoices/new` | Implemented (Codex integration), browser-tested | Complete drafts, retry with same UUID, conflicts, legacy, deletion covered by `complete-draft-cloud.spec.ts`. Hosted acceptance: Blocked: backend/owner (migrations). |
| 5 | Template library | `#templates` | Implemented, sweep-verified | Free/premium filter; premium not unlocked client-side. |
| 6 | Template preview | `#templates` (sheet) | Implemented, sweep-verified | Server-rendered sample PDF. |
| 7 | Client directory | `#clients` | Implemented, sweep-verified | Guest sign-in prompt; private contacts by RLS. |
| 8 | Client details | `#clients/{id}` | Implemented, sweep-verified | Activity with certainty labels. |
| 9 | Settings | `#settings[/section]` | Implemented, sweep-verified | See Settings below. |
| 10 | Help and support | `#help` | Implemented, sweep-verified | |
| 11 | Account switcher | dialog | Implemented, sweep-verified | |
| 12 | Share panel | dialog | **Repaired in this branch** | See Sharing below. |
| 13 | Aries assistant | dialog | **Repaired in this branch** | Retitled; rule-based and offline, never presented as an AI model. |

## Directive requirements

| § | Requirement | Status | Evidence / dependency |
| --- | --- | --- | --- |
| 8 | Home with honest aggregates | Partial | Sample workspace is fictional and isolated; live personal aggregates need an approved aggregate API (Blocked: backend). |
| 9 | Complete-draft round trip, retry, conflicts, legacy, deletion | Implemented (Codex), browser-tested | `complete-draft-cloud.spec.ts`; hosted two-account acceptance Blocked: backend/owner (complete-draft storage proposal not applied). |
| 10 | Truthful sharing, real PDF, safe file names, Telegram domain | **Verified in this branch** | Primary action is "Save as PDF or print"; page title set to sanitized file name only during printing; text destinations labelled as summaries; DOCX/PNG/XLSX no longer advertised; Telegram uses the page origin, not the unverified `vayad.app`. Test: `workspace-tools.spec.ts`. A generated PDF *file* for native share needs a server renderer that accepts the complete draft (current `draft.pdf` is ASCII-only, single tax rate, no discounts): Blocked: backend. |
| 10 | 50-line multi-page print | Verified (Codex) | `print-estimate.spec.ts`. |
| 11 | Priority template acceptance (30) | Partial | Catalog and previews exist; per-template visual/licensing/entitlement acceptance not yet recorded. Entitlements: Blocked: backend. |
| 12 | Payment QR experience | Blocked: backend | No released payment-link/QR contract. UI must not build QR from client guesses; nothing added. |
| 13 | Aries assistant honesty and approval | Verified | Proposal requires approval and review (`autopilot.spec.ts`); title no longer says "AI". Model-backed assistant: Blocked: backend/owner. |
| 14 | Automation studio, dry run, disabled activation | Verified | `autopilot.spec.ts` dry run; "Approve & enable" stays disabled until providers/workers are accepted (Blocked: backend/owner). |
| 15 | Auth and onboarding | Verified (synthetic) | OTP, errors, expiry, auto-submit, celebration, MFA challenge covered by `onboarding*.spec.ts`, `account-mfa.spec.ts`. Hosted Google/Apple/MFA: Blocked: owner (provider configuration, test accounts). |
| 16 | Settings truthfulness | Verified | Locked notifications, review-draft policies, privacy request states (`settings*.spec.ts`). |
| 17 | Internationalization | Partial | Shared market catalog (249/184/178), locale-aware formatting, currency precision. User-entered RTL text now renders in its own direction (this branch). Translated UI and RTL layout mirroring: Blocked: owner (no approved translations; app text is English). |
| 18 | Apple UX | Blocked: infrastructure | No macOS/Xcode runner in this environment; SwiftUI parity unverified. |
| 19 | Android UX | Blocked: infrastructure | Android SDK unavailable here; device rendering unverified. |
| 20 | Motion | Implemented, partially verified | Reduced motion honoured (sweep runs with `reducedMotion: reduce`); frame-pacing profile on device pending. |
| 21 | Performance | See [performance](#performance) | Lab only; no field data exists. |
| 22 | Accessibility and responsive | See [visual acceptance](#visual-acceptance) | |
| 22 | Safe areas on notched devices | **Repaired in this branch** | `viewport-fit=cover` added; every edge already pads with `env(safe-area-inset-*)`, which previously evaluated to 0 on iOS Safari and Android edge-to-edge. |
| 26 | Independent review | Pending | See [independent review](#independent-review). |

## Visual acceptance

_Filled from the exact-commit sweep (13 screens × 6 viewports × 2 themes)._

## Performance

_Filled from lab measurements on the production build._

## Independent review

_Pending._

## Codex dependency register

| ID | Severity | Dependency | Affected frontend | Customer consequence | Acceptance |
| --- | --- | --- | --- | --- | --- |
| C1 | P0 | Apply and verify migrations 010–016 and the complete-draft storage proposal in an approved rollout | Editor, invoice list, export, recurring drafts | Cloud save of complete drafts unavailable in production (capability flag off) | Hosted two-account round trip of every field, retry, conflict and deletion |
| C2 | P0 | Hosted identity acceptance (OTP/magic link, Google/Apple PKCE, MFA, revocation) | Account dialog, onboarding, MFA settings | Unverified sign-in paths in production | Two approved accounts, recorded evidence |
| C3 | P1 | Complete-draft PDF renderer (Unicode, per-line discount/tax, premium designs) | Share panel, editor | PDF only via the browser print dialog; no file for native share sheets | Server returns PDF whose totals equal snapshot totals |
| C4 | P1 | Payment link/QR contract and provider acceptance | Invoice details, share, premium templates | No payment QR on invoices | Server-generated destination, status from verified ledger only |
| C5 | P2 | Live personal dashboard aggregates | Home | Personal Home shows empty/unavailable figures | Authorized aggregate API with per-currency totals |
| C6 | P2 | Template entitlements | Template library | Premium designs preview-only | Server entitlement check |
| C7 | P2 | Model-backed assistant (zero-retention provider, quotas) | Aries assistant | Assistant stays rule-based | Approved provider contract and safety review |
| C8 | P1 | Main branch protection | Repository | Unreviewed pushes possible | Required checks on `main` |

## Owner authorization required

Production deployment or promotion; production migrations; live email, payments or paid AI; hosted test accounts
for identity acceptance; native signing and store publication; approval of translated interface copy; any
public use of the private design references.

## GO / NO-GO (this branch)

| Release | Decision | Reason |
| --- | --- | --- |
| Draft-only web | NO-GO until C1, C2 and independent review | Source and synthetic tests are green; hosted acceptance outstanding. |
| Full financial web | NO-GO | C1–C4, qualified Philippine tax/legal review, provider and worker acceptance. |
| Apple | NO-GO | No Xcode build or device evidence in this environment. |
| Android | NO-GO | No SDK build or device evidence in this environment. |
