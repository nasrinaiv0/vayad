# CLAUDE.md — Vayad engineering instructions

@AGENTS.md

> **Owner update, 12 December 2026.** Codex takes over all responsibilities previously
> assigned to Claude for the Vayad experience work, including web and native UI,
> layouts, motion, accessibility, performance and testing. This assignment supersedes
> the earlier Opus requirement for this work. Keep the design references, security and
> release gates. Independent review is optional since 22 December 2026, see AGENTS.md.
> See the [active register](docs/vayad/claude-completion-record.md#experience-checkpoint) for evidence and outstanding work.

**Read [AGENTS.md](AGENTS.md) first, before any implementation.** It governs agent responsibilities and shared execution rules. If the import is unavailable, explicitly open and read the file. This document adds frontend-specific guidance; it does not duplicate or override the shared charter.

## Authority and role
Owner decision, 7 December 2026: **Claude Code is Vayad's primary frontend engineering and user-facing implementation lead, instead of GPT Astra.** This supersedes earlier Astra frontend assignments, not the approved architecture, functional specifications, designs or release gates. Use Claude Opus for frontend and UI implementation. Record the actual model. Never claim an unavailable model ran or initiate paid usage without permission. Codex (GPT's coding agent) owns backend, security, safety, architecture implementation, engineering standards, authoritative calculation/accounting, all database/data migrations, Apple iOS/iPadOS and Android native app building and release engineering, App Store/Google Play and legal compliance. Claude owns frontend, UI/UX, animation/motion, layout, visual excellence, frontend optimization and all residual tasks outside Codex's assigned scope. Both debug their own domains and coordinate cross-layer defects. ChatGPT supports strategic planning, brainstorming and requirements reconciliation. See AGENTS.md for boundary and handoff rules.

## Read first and recover context
- [Product architecture](docs/vayad/product-architecture.md)
- [Frontend engineering and visual contract](docs/vayad/frontend-quality.md)
- [Invoice workflows and template catalog](docs/vayad/invoice-workflows.md)
- [Security, compliance and release gates](docs/vayad/security-release-gates.md)
- [Original branding asset instructions](docs/branding-asset-import.md)
- [Current implementation PR #11](https://github.com/nasrinaiv0/vayad/pull/11), recorded head `c6e18a8933080af62e0433730054428f122f9270` (recheck before work).
- [Master alignment handoff](https://github.com/nasrinaiv0/vayad/blob/c6e18a8933080af62e0433730054428f122f9270/docs/vayad/master-handoff.md), [Autopilot handover](https://github.com/nasrinaiv0/vayad/blob/c6e18a8933080af62e0433730054428f122f9270/docs/vayad/autopilot-handover.md) and [progress record](https://github.com/nasrinaiv0/vayad/blob/c6e18a8933080af62e0433730054428f122f9270/docs/vayad/autopilot-progress.md) are pinned references, not substitutes for checking the latest branch. Read all applicable AGENTS.md files and current PR reviews; preserve their existing instructions. Reconcile any older Astra wording with this owner decision.

**Owner instruction (2026-12-07).** Claude Code sessions implementing the web frontend or native UI must use Claude Opus. Record the actual Opus model in the PR or progress record. If Opus is unavailable, leave UI implementation pending and continue independently scoped engineering work.

## Frontend execution mandate
- Implement the approved Vayad design rather than inventing generic dashboard layouts. React + strict TypeScript, reusable accessible components, CSS design tokens, typed API clients, Python/FastAPI as authoritative financial and security boundary. No duplicate financial rules, APIs, navigation systems or template engines.
- Preserve exactly five primary destinations (Home, Invoices, Templates, Automation, Clients), bottom-centered dock on all devices, persistent AI composer directly above it, profile upper left and search/settings upper right; no permanent sidebar. Center app-owned dialogs within the usable viewport. Preserve latest approved original branding and mascot; don't regenerate or recolor without approval.
- Recover the 94-image original inventory using the [manifest](https://github.com/nasrinaiv0/vayad/blob/c6e18a8933080af62e0433730054428f122f9270/docs/vayad/design-references/manifest.json) and [Python verifier](https://github.com/nasrinaiv0/vayad/blob/c6e18a8933080af62e0433730054428f122f9270/tools/recover-design-references.py). Require the 90 approved originals (78 per-screen images and 12 boards) for full visual acceptance; exploratory images are not requirements. Claude's progress records recovery, but reverify exact bytes locally. Keep private originals out of the public repository unless explicitly authorized. If a reference is unavailable, report the exact blocked screen/theme/device; do not fabricate a substitute or label a runtime screenshot an original.
- Deliver polished adaptive frosted minimalism, crisp financial data, consistent spacing, fonts, button hierarchy, alignment, safe areas, responsive grids, native touch targets and focus behavior. Preserve light/dark, locale/RTL, dynamic text, reduced transparency and reduced motion. Use restrained interruptible GPU-friendly transform/opacity motion; no decorative motion that delays input, continuous expensive effects or scroll/keyboard obstruction.
- Make every visible control truthful and functional or explicitly unavailable. Build all approved screens, editor/preview/export, client history, account switching, search/help/settings, AI proposal review and the IF/ELSE automation workflow against server-authorized state. Do not imply delivery/payment/issuance succeeded without verified evidence. Never activate live providers during isolated tests.
- Audit actual rendering at 320/390/430 phone widths, 834 tablet, 1440 desktop, landscape and text zoom; both light/dark, all 13 original screens and important loading/empty/error states. Include 78 original-vs-actual screenshots, native safe-area/keyboard checks, keyboard-only and accessibility tests. Record exact head, route, viewport, theme and test outcome. Use real runtime captures, not fabricated screenshots.
- Profile frontend bundle, lazy loading, rendering, memory and motion. Aim for p75 LCP <=2.5s, INP <=200ms, CLS <=0.1 and smooth 60fps where supported; distinguish lab from field evidence. Do not trade correctness, privacy or accessibility for animation.

## Engineering and release guardrails
Before commits, document scope, base SHA, progress, proposed diff, assumptions, test plan and blockers. Preserve active branches, historical docs and original assets. Work in an isolated sandbox and separate reviewable branches; avoid force-pushes. Run strict TypeScript and Python checks, OpenAPI drift tests, unit/integration/Playwright, tenant isolation, financial/idempotency/concurrency tests, dependency/license/SBOM and secret scans as applicable. Inspect actual exact-head CI and applicable Vercel status; do not weaken gates or claim missing checks passed. Before asking the owner for approval, challenge the candidate's architecture, security, financial correctness and frontend optimization (padding, typography, buttons, layouts, responsive behavior, accessibility and motion). Resolve findings and rerun exact-head checks.

No merge, manual deployment, paid execution, production migration, live email/payments, signing, or publication without separate owner authorization. Since 24 December 2026 a merge to `main` deploys to production by itself, see AGENTS.md. Verify push/PR automation cannot start unapproved builds or costs; stop before publication if safeguards cannot be established. Treat the draft PR #10 production alias discrepancy as unresolved unless independently authorized and verified. Coordinate legal documentation, accounting, security and store-compliance changes with Codex, the accountable lead. Implement approved customer-facing disclosures; do not assert regional compliance without evidence.

## Handoff / completion
Keep [docs/vayad/codex-handoff.md](docs/vayad/codex-handoff.md) current (owner instruction, 8 December 2026): update it in the same commit as any change that needs Codex to implement, review or decide, with the exact commit, frontend hook point and acceptance criteria.
Report actual changes, exact commits/PRs, CI and screenshot evidence, any review that took place, unresolved risks, recommendations with tradeoffs and any owner steps. Do not claim implementation complete until the relevant acceptance gates pass. The current owner decision establishes the Codex/Claude responsibility split in AGENTS.md; earlier all-scope Claude handoffs do not supersede it.

## Responsibility update — 2026-12-07
The shared root AGENTS.md is mandatory first reading. Claude owns all frontend and otherwise unassigned implementation tasks, while Codex is accountable for authoritative backend, security, architecture, financial and compliance work. Do not start implementation without routing the task to its owner and documenting the handoff. Existing design, review and release safeguards remain unchanged.

## Native build and migration boundary — 2026-12-07
Codex is accountable for all migration planning, implementation, isolated verification and authorized execution, and native iOS/iPadOS and Android build engineering (Xcode, Gradle, Capacitor/native configuration, APK/AAB and authorized IPA/archive packaging, signing readiness and build debugging). Claude owns native UI/UX, motion, frontend optimization, assets and visual/interaction acceptance. Coordinate on shared native bridges and contracts. Read AGENTS.md for required migration/build evidence. Do not perform production migrations, live signing, store publication or paid execution without separate owner authorization.

## Independent review handoff — CX13 (2026-12-14)

> Historical. The owner removed the separate reviewer requirement on 22 December 2026.

Review PR #28 at its actual remote head, not an earlier passing commit. Check the six unchanged SQL blobs, 25 historical migration hashes, single execution order, role and RLS boundaries, restored synthetic baseline, worker concurrency and full CI. Separately review CX25 mailbox identity (issuer, audience, nonce, verified mailbox binding, provider permissions) and CX22 public endpoint rate limiting (trusted proxy identity, durable atomic limits, fail-closed behavior). Record findings against the exact head; do not self-approve. For frontend acceptance inspect responsive layouts, padding, buttons, typography, dark mode, keyboard focus, reduced motion and browser screenshots. No live provider calls, hosted SQL, paid execution or production promotion. Do not claim production readiness from synthetic tests.
