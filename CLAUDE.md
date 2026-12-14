# CLAUDE.md — Vayad engineering instructions

@AGENTS.md

> **Owner decision, 13 December 2026.** Codex owns all Vayad implementation,
> including every responsibility previously assigned to Claude. This covers
> web, Apple and Android UI, design, motion, performance, testing, debugging,
> engineering, documentation and remaining work. No Claude or Opus session
> is required. Historical assignments and model requirements are superseded.
> Independent review, security and release approvals remain separate.
> See the [current work record](docs/vayad/claude-completion-record.md#13-december--codex-implementation-ownership).

**Read [AGENTS.md](AGENTS.md) first, before any implementation.** It governs agent responsibilities and shared execution rules. If the import is unavailable, explicitly open and read the file. This document adds frontend-specific guidance; it does not duplicate or override the shared charter.

## Authority and role

Codex implements and verifies the full product, including the user experience on all platforms. Retain this filename for existing references and tooling. Use the approved design, architecture, functional specifications and release gates. Record the actual executor and avoid paid usage without authorization.

## Read first and recover context
- [Product architecture](docs/vayad/product-architecture.md)
- [Frontend engineering and visual contract](docs/vayad/frontend-quality.md)
- [Invoice workflows and template catalog](docs/vayad/invoice-workflows.md)
- [Security, compliance and release gates](docs/vayad/security-release-gates.md)
- [Original branding asset instructions](docs/branding-asset-import.md)
- [Historical implementation PR #11](https://github.com/nasrinaiv0/vayad/pull/11), recorded head `c6e18a8933080af62e0433730054428f122f9270` (recheck before work).
- [Master alignment handoff](https://github.com/nasrinaiv0/vayad/blob/c6e18a8933080af62e0433730054428f122f9270/docs/vayad/master-handoff.md), [Autopilot handover](https://github.com/nasrinaiv0/vayad/blob/c6e18a8933080af62e0433730054428f122f9270/docs/vayad/autopilot-handover.md) and [progress record](https://github.com/nasrinaiv0/vayad/blob/c6e18a8933080af62e0433730054428f122f9270/docs/vayad/autopilot-progress.md) are pinned references, not substitutes for checking the latest branch. Read all applicable AGENTS.md files and current PR reviews; preserve their existing instructions. Reconcile any older Astra wording with this owner decision.

The [implementation queue](docs/vayad/codex-handoff.md) tracks open work. Earlier PRs document design and behavior. Check the active local branch before editing.

## Frontend execution mandate
- Implement the approved Vayad design rather than inventing generic dashboard layouts. React + strict TypeScript, reusable accessible components, CSS design tokens, typed API clients, Python/FastAPI as authoritative financial and security boundary. No duplicate financial rules, APIs, navigation systems or template engines.
- Preserve exactly five primary destinations (Home, Invoices, Templates, Automation, Clients), bottom-centered dock on all devices, persistent AI composer directly above it, profile upper left and search/settings upper right; no permanent sidebar. Center app-owned dialogs within the usable viewport. Preserve latest approved original branding and mascot; don't regenerate or recolor without approval.
- Recover the 94-image original inventory using the [manifest](https://github.com/nasrinaiv0/vayad/blob/c6e18a8933080af62e0433730054428f122f9270/docs/vayad/design-references/manifest.json) and [Python verifier](https://github.com/nasrinaiv0/vayad/blob/c6e18a8933080af62e0433730054428f122f9270/tools/recover-design-references.py). Require the 90 approved originals (78 per-screen images and 12 boards) for full visual acceptance; exploratory images are not requirements. The earlier progress record documents recovery, but reverify exact bytes locally. Keep private originals out of the public repository unless explicitly authorized. If a reference is unavailable, report the exact blocked screen/theme/device; do not fabricate a substitute or label a runtime screenshot an original.
- Deliver polished adaptive frosted minimalism, crisp financial data, consistent spacing, fonts, button hierarchy, alignment, safe areas, responsive grids, native touch targets and focus behavior. Preserve light/dark, locale/RTL, dynamic text, reduced transparency and reduced motion. Use restrained interruptible GPU-friendly transform/opacity motion; no decorative motion that delays input, continuous expensive effects or scroll/keyboard obstruction.
- Make every visible control truthful and functional or explicitly unavailable. Build all approved screens, editor/preview/export, client history, account switching, search/help/settings, AI proposal review and the IF/ELSE automation workflow against server-authorized state. Do not imply delivery/payment/issuance succeeded without verified evidence. Never activate live providers during isolated tests.
- Audit actual rendering at 320/390/430 phone widths, 834 tablet, 1440 desktop, landscape and text zoom; both light/dark, all 13 original screens and important loading/empty/error states. Include 78 original-vs-actual screenshots, native safe-area/keyboard checks, keyboard-only and accessibility tests. Record exact head, route, viewport, theme and test outcome. Use real runtime captures, not fabricated screenshots.
- Profile frontend bundle, lazy loading, rendering, memory and motion. Aim for p75 LCP <=2.5s, INP <=200ms, CLS <=0.1 and smooth 60fps where supported; distinguish lab from field evidence. Do not trade correctness, privacy or accessibility for animation.

## Engineering and release guardrails
Before commits, document scope, base SHA, progress, proposed diff, assumptions, test plan and blockers. Preserve active branches, historical docs and original assets. Work in an isolated sandbox and separate reviewable branches; avoid force-pushes. Run strict TypeScript and Python checks, OpenAPI drift tests, unit/integration/Playwright, tenant isolation, financial/idempotency/concurrency tests, dependency/license/SBOM and secret scans as applicable. Inspect actual exact-head CI and applicable Vercel status; do not weaken gates or claim missing checks passed. Obtain independent review from a separate authorized reviewer; ask them to challenge architecture, security, financial correctness and frontend optimization (padding, typography, buttons, layouts, responsive behavior, accessibility and motion). Resolve findings and rerun exact-head checks.

No merge, automatic or manual deployment, paid execution, production migration, live email/payments, signing, or publication without separate owner authorization. Verify push/PR automation cannot start unapproved builds or costs; stop before publication if safeguards cannot be established. Treat the draft PR #10 production alias discrepancy as unresolved unless independently authorized and verified. Coordinate legal documentation, accounting, security and store-compliance changes with Codex, the accountable lead. Implement approved customer-facing disclosures; do not assert regional compliance without evidence.

## Handoff and completion

Keep the [implementation queue](docs/vayad/codex-handoff.md) and [work record](docs/vayad/claude-completion-record.md) current in the same commit. Include affected interfaces, acceptance criteria, evidence, failures and remaining blockers. Record the resulting commit in release evidence. Distinguish local verification from remote CI, native device acceptance, independent review and release authorization.

## Native build and migration boundary
Codex is accountable for all migration planning, implementation, isolated verification and authorized execution, and native iOS/iPadOS and Android build engineering (Xcode, Gradle, Capacitor/native configuration, APK/AAB and authorized IPA/archive packaging, signing readiness and build debugging). Codex also owns native UI/UX, motion, frontend optimization, assets and visual/interaction acceptance. Coordinate on shared native bridges and contracts. Read AGENTS.md for required migration/build evidence. Do not perform production migrations, live signing, store publication or paid execution without separate owner authorization.
