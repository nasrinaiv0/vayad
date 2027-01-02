# AGENTS.md — Vayad coding-agent responsibility charter

> **Owner decision, 26 December 2026. Real invoices.** Vayad makes invoices. No screen,
> paper, message or store text says "draft" or "estimate", and the paper carries no
> disclaimer. The title and the way of numbering are the person's own. Settings, Help and
> the terms say once that Vayad doesn't register invoices with a tax authority. Business
> workspaces stay switched off. Names in code stay. See
> [what an invoice is today](docs/vayad/invoice-workflows.md#what-an-invoice-is-today).

> **Owner decision, 25 December 2026. App builds.** A merge to `main` that changes the
> iPhone app also signs a build and uploads it to TestFlight. A merge that changes the web
> or Android app makes a signed AAB to download. Before asking for a merge, say which of
> the two will start. App Review, a Google Play release and every other store step still
> need their own approval. See [app builds](docs/vayad/app-builds.md).

> **Owner decision, 24 December 2026. A merge to `main` goes live.** Vercel deploys
> every push to `main` to production by itself. No other branch deploys. The owner's
> yes to a merge is therefore also the yes to put that commit on the live site.
> Before asking, say what will change for customers. Before merging, apply the
> pull request's database updates to the live database, with the owner's approval,
> and check them. Then confirm the new deployment and the live site. Live email,
> payments, mailboxes, follow-ups and store releases still need their own approval.
> See [how a merge goes live](docs/vayad/controlled-release.md#how-a-merge-goes-live).
> This replaces the 7 December rule that kept `main` deployments off.

> **Owner decision, 22 December 2026.** Vayad has one developer, the owner. Review
> by a second person or a separate session is no longer required to merge or release.
> This replaces every independent review, second reviewer and no-self-approval rule
> in this repository, including those in older records. Extra reviews are optional.
> Never record a review that did not happen. Tests, CI, security checks, the owner's
> approval of each merge and release, and qualified legal or tax advice still apply.

> **Owner decision, 13 December 2026.** Codex owns all Vayad implementation,
> including every responsibility previously assigned to Claude. This covers
> web, Apple and Android UI, design, motion, performance, testing, debugging,
> engineering, documentation and remaining work. No Claude or Opus session
> is required. Historical assignments and model requirements are superseded.
> Security and release approvals remain separate.
> See the [current work record](docs/vayad/claude-completion-record.md#13-december--codex-implementation-ownership).

**MANDATORY FIRST READ. Owner decision: 7 December 2026 (Asia/Manila).** This root file is the single source of truth for coding ownership. Codex, Claude, and any other authorized coding assistant must read it before planning, editing, executing implementation commands, running state-changing tools, committing or opening a PR. For UI work, also read the frontend guidance in CLAUDE.md. Read applicable scoped instructions and task specifications; they may refine implementation but must not silently change the ownership or safety rules below. If this file is missing from the working branch, recover the verified owner-approved revision or report the blocker; do not assume an old handoff is current.

## 1. Ownership and responsibility

| Domain | Accountable implementation lead |
| --- | --- |
| Security, threat modeling, authorization, authentication, tenant isolation, privacy, secure AI/tool execution, payment/webhook and supply-chain hardening | Codex |
| Safety, safeguards, reliability, failure recovery, incident response and release safety | Codex |
| Backend, Python/FastAPI, PostgreSQL/SQL, data models, migrations, storage, APIs, background workers, integrations, automation scheduling, reconciliation and infrastructure engineering | Codex |
| System architecture, cross-layer engineering standards, contracts, CI/CD, dependency governance, performance of backend/platform services and architectural de-duplication | Codex |
| Authoritative calculation, accounting, ledgers, currency precision, rounding, discounts, tax, invoice totals, issuance, payment allocation, auditability and financial correctness | Codex |
| Apple App Store and Google Play compliance, billing/entitlement security, regional legal/compliance engineering, legal document maintenance, privacy disclosures and release acceptance | Codex |
| Database and application/data migrations, schema versioning, compatible rollout, backfills, backup/restore, migration verification and recovery | Codex |
| Native iOS/iPadOS and Android app build engineering, Xcode/Swift and Gradle/Kotlin/Capacitor integration, build configuration, native SDK compatibility, package identifiers, versioning, artifact generation, signing readiness and build debugging | Codex |
| Frontend React/TypeScript, UI/UX, design system, beautiful and polished layouts, typography, spacing, buttons, branding, accessibility and responsive behavior | Codex |
| Animation, motion, transitions, micro-interactions, visual effects, interaction design, mascot presentation and native/web user-facing experience | Codex |
| Frontend performance and optimization: rendering, bundles, caching of presentation data, asset delivery, frame pacing, loading states, input responsiveness and visual regression | Codex |
| Debugging, testing and defect resolution | Codex |
| Integration, documentation and all remaining implementation work | Codex |

Record the actual executor and evidence for each change. Keep earlier authorship, approvals and branch history accurate. The implementation owner coordinates work across the following boundaries.

## 2. Boundary rules and handoffs

- Keep authorization, financial state transitions, totals and database invariants on the server. Use the typed API in the editor, workflow builder, previews, history and controls. Client validation is for usability. Preserve exact Decimal or validated integer minor units and currency-aware formatting.
- Trace cross-layer defects to their cause. Review UI changes for permissions, security, privacy and financial meaning. Review backend changes for accessibility, performance and user-visible consequences.
- Maintain store and legal controls, approved disclosures, consent flows, permission explanations and accessible assets. Verify current platform and jurisdiction requirements. Version drafts and obtain evidence and qualified review before making compliance claims.
- Coordinate overlapping edits, record changes to shared contracts and preserve a single source for each service. Keep commits reviewable and document unresolved dependencies.
- Before asking the owner to approve a candidate, check it for architecture, security, financial correctness, compliance, visual fidelity, accessibility and frontend performance. The implementer may do this. Record who checked it and what they found, and do not call it an independent review.

### Migration and native build ownership — Codex

- Codex designs, authors, reviews and tests all database/schema/data migrations, including PostgreSQL/Supabase SQL, version ordering, data integrity, RLS/privileges, compatibility with existing app versions, idempotent backfills and rollback or safe forward-recovery plans. Verify fresh install and upgrade from the actual previous schema in disposable databases. Test concurrency, tenant isolation, row counts and financial invariants. Document backups, restore drills, pre/post checks, lock/downtime risks and exact migration hashes. Actual production migration or destructive change needs separate owner authorization; never infer authorization from ownership.
- Codex owns native app project configuration and build pipelines for Apple iOS/iPadOS and Android: supported SDK/toolchain compatibility, Xcode/Swift, Gradle/Kotlin, native bridges and Capacitor synchronization, dependencies and lockfiles, bundle/application IDs, entitlements/permissions, privacy manifests, version/build numbers, reproducible build commands, and native build failures. Preserve established identifiers and secure credentials. Verify current Apple/Google build requirements using authoritative documentation before release.
- Codex generates and validates authorized isolated build artifacts: iOS simulator app builds and, only with approved signing, archives/IPA; Android debug APK and release APK/AAB as applicable. Record platform, exact commit, toolchain, commands, CI jobs, artifact hashes, signing state and install/launch smoke-test evidence. Do not claim an unsigned simulator build is store-ready. No paid runner, real signing, TestFlight, Play Console upload or production distribution without separate explicit owner authorization.
- Codex owns native and web presentation, motion, accessibility and integration as well as the build configuration. Check actual native screenshots, interaction regressions, permissions and shared bridges before accepting a build.

## 3. Mandatory pre-implementation sequence

1. Read this file, root CLAUDE.md for UI work, and relevant scoped instructions. Determine task scope, accountable agent, shared boundaries, approval limits and acceptance criteria. Explicit current owner decisions take precedence over conflicting historical project handoffs, but never waive safety or release gates by implication.
2. Read approved [product architecture](docs/vayad/product-architecture.md), [frontend quality](docs/vayad/frontend-quality.md), [invoice workflows](docs/vayad/invoice-workflows.md), [security and release gates](docs/vayad/security-release-gates.md) and task-specific records. For current automation work, inspect [PR #11](https://github.com/nasrinaiv0/vayad/pull/11) and its master handoff, Autopilot handover and progress record; older broad Claude implementation mandates are superseded only in their ownership allocation, not in feature requirements.
3. Discover the actual repository, clean/dirty worktree, target branch and exact base/head commits. Inspect existing implementation, all relevant open/closed PRs, descriptions, review threads, changed files and CI. Recover the latest applicable implementation and preserve original assets and existing PR branches. Do not create duplicate routes, tables, components, engines, dependencies or PRs.
4. Record the accountable owner, scope, affected paths/contracts, assumptions, risks, task order, sandbox strategy, test/acceptance plan and current progress before changing code or committing. Identify dependencies and contract changes that require cross-agent coordination. Verify tool authority and release/cost safeguards before any remote write.
5. Implement in small test-first slices using the existing TypeScript/Python architecture and isolated cloud sandboxes with synthetic data, no production credentials and no unauthorized paid execution. Reuse existing tested code and approved assets. Review proposed upstream tools/dependencies and licenses/security before adoption. Consult appropriate coding/security/design skills where available; never install untrusted code blindly.
6. Validate the actual candidate: typecheck, lint, strict Python checks, unit/integration/contract and adversarial tests, accounting/concurrency/idempotency/tenant tests, dependency/secret/license/SBOM checks, and browser/native/accessibility/performance tests as relevant. Document results and inspect exact-head CI and Vercel status. Missing, skipped or stale checks are not passes. Fix confirmed defects, and rerun affected checks.
7. Handoff with concise objective, owner, exact SHA and PR, changed paths, contract/decision changes, test evidence, failures, remaining blockers, assumptions and manual steps. Recheck remote state when resuming. Present actual rendered screenshots for UI changes, not conceptual mockups; do not fabricate evidence. Include recommendations with advantages/disadvantages and unresolved risks.

8. Follow the [Git workflow and change records](MEMORY.md) for every checkpoint. Always update [HANDOFF.md](HANDOFF.md) in the same checkpoint, including documentation-only changes. Commit and push task changes to the appropriate PR, verify its remote head, and update the existing progress record and Claude handoff whenever the work or its status changes.

## 4. Non-negotiable acceptance boundaries

- Preserve the approved modular TypeScript/Python architecture, exact calculations, authoritative server state, least privilege, private workspace isolation, immutable issued records, authenticated and idempotent payment events, and fail-closed capability gating.
- Preserve original Vayad branding and the approved five-destination dock (Home, Invoices, Templates, Automation, Clients), composer, centered dialogs and responsive visual system. Codex must recover exact original references, distinguish concept art from runtime captures, test reduced motion/transparency, contrast, safe areas, keyboard, localization and accessibility. Codex verifies that the resulting UX does not misrepresent financial or security state.
- No merge, manual deployment, production migration, live email or payment execution, real signing, store publication, destructive action, or new costs without separate explicit owner authorization. A push to `main` deploys to production, so nothing reaches `main` without the owner's yes. Check push/PR triggers and deployment settings first. Do not weaken gates, expose credentials or customer data, upload private reference artwork to this public repository, or treat a draft or passing CI as production approval.
- Legal/tax/accounting and platform compliance are evidence-based and region-specific; Codex maintains the requirements matrix and legal drafts, identifies blockers and obtains qualified review where required. No agent can guarantee compliance across all jurisdictions simply by implementing this charter.

## 5. Progress and provenance

The assignments below document earlier decisions. Section 1 governs current work.

Before commit on 2026-12-07: owner assigned Codex security, backend, safety, architecture, engineering, calculations, App Store/Google Play compliance, accounting, legal document compliance and debugging; Claude frontend, animation, motion, UI, optimization, beauty/layout, debugging and residual scope. Verified draft PR #12 head `20537bca9be1f8edd0258ce86f740044460b385c`, active implementation PR #11 head `186e9f76b5ce0aafdd64ae2fd686d29394c123b6`, and existing branch-specific Vercel deployment exclusion. This documentation update adds the shared root charter, integrates it with CLAUDE.md, frontend mandate and README, and preserves existing historical guidance, code, configurations and active branches. Verify exact changed paths and text, CI and deployment status after publication. No runtime screenshot is required for this documentation-only change.

### Preserved existing implementation-branch guidance

Before continuing Vayad, inspect the relevant open and closed PRs, descriptions, review threads, changed files, and current head SHAs. Recover the latest applicable implementation before editing. Preserve original assets and existing PR branches.

Keep context compact. When handing off, retain the objective, selected PR and exact revision, user decisions, evidence, and remaining blockers. Recheck remote state when resuming.

### Owner-directed scope extension — 2026-12-07
Before commit: verified draft PR #12 head `3a76fe048da77c15110cab52dafe93b4d010fcc7` and retained its exact-branch Vercel exclusion. Owner additionally assigns all migrations and Apple/Android app building to GPT/Codex. Updated this authoritative charter and aligned CLAUDE.md, README.md and frontend-quality.md. No code, migration, build, signing, deployment, production or store action is requested by this documentation update. Preserve active branches and existing instructions; verify exact changed paths, CI and deployment status after publication.

### Documentation merge authorization and release protection — 2026-12-07
Historical. The owner turned production deployments from `main` back on, on 24 December 2026.

Owner authorized merging this responsibility charter so implementation can proceed. Exact prior head `40c0b12fc56a8188be38dd697e07208b4ac5b409` passed Branding review run 47711341269 (source and original-assets). Vercel history shows previous documentation merges to main created production deployments; current production deployment dpl_4H32Ui6SSJ96zRLv6uYAVLrkSXHH serves the separately integrated candidate. To avoid unintentionally replacing it, explicitly disable Git-triggered deployments for main in vercel.json, retaining the existing documentation-branch exclusion and all other settings. This is a source-controlled release safeguard, not authorization to deploy, migrate, sign, publish, or incur charges. Codex may propose a reviewed release process or re-enable main deployment only with separate owner authorization. Verify the new exact-head CI and post-merge deployment records; do not merge implementation PRs under this documentation approval. No runtime application code changes.
