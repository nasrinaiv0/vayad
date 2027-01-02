# Vayad — master alignment remediation and automation implementation handoff

> **Current handoff · 31 December 2026.** Read and update [HANDOFF.md](../../HANDOFF.md) for each checkpoint. It records the active PR, four pending migrations, verification and the next owner decision. The material below preserves earlier requirements and decisions. Check the [publishing checklist](publishing-checklist.md) before acting.

> **Owner decision, 13 December 2026.** Codex owns all Vayad implementation,
> including every responsibility previously assigned to Claude. This covers
> web, Apple and Android UI, design, motion, performance, testing, debugging,
> engineering, documentation and remaining work. No Claude or Opus session
> is required. Historical assignments and model requirements are superseded.
> Independent review, security and release approvals remain separate.
> See the [responsibility charter](../../AGENTS.md) and [current work record](claude-completion-record.md#13-december--codex-implementation-ownership).

Earlier branch names, role assignments and verification results below are historical. Retain the feature requirements and acceptance checks.

**To:** Claude, acting as principal full-stack, financial systems, product design and security engineer  
**Repository:** https://github.com/nasrinaiv0/vayad  
**Prepared:** 7 December 2026 (Asia/Manila)  
**Purpose:** Implement the approved Vayad product and exact original frontend direction; close documented functional, architectural, security and release-governance gaps; implement the owner's automated invoicing and collection workflow.  
**Authority:** This is an implementation brief, not permission to merge, deploy, apply production migrations, enable real payments/email, incur charges or publish. Do not silently expand release authority. Use the strongest available authorized Claude model; report its actual identity, not a presumed model version. The owner previously requested Opus 5.5 review; if unavailable, disclose that and obtain approval for any substitution that would satisfy an independent-review gate.

## 1. Read first: source of truth, not another redesign

Do not treat the currently deployed draft workspace as the approved visual reference. Do not invent a new UI or replace the original designs with generic dashboard templates. Start from the existing implementation, preserve working components and security boundaries, and reconcile each requirement against the original design images and approved documents.

Priority order: (1) current explicit owner decisions and release restrictions; (2) approved product architecture and frontend contract; (3) original per-screen layout PNGs; (4) original approved overview boards; (5) existing implementation for reusable behavior only. Exploratory moodboards are not authoritative, particularly any sidebar layout. If a reference conflicts with accessibility, safe areas, responsive behavior or financial correctness, preserve the intent, document the smallest justified deviation, and obtain owner approval for material changes. Do not embed a screenshot as the UI. Implement real accessible React components, genuine state and responsive CSS.

Required repository reading (links pinned to audited PR #10 head):

- [Approved product architecture](https://github.com/nasrinaiv0/vayad/blob/f7e684e7b1b18a53c307cb01ccddfd8bfa8cc9a5/docs/vayad/product-architecture.md)
- [Frontend quality and visual contract](https://github.com/nasrinaiv0/vayad/blob/f7e684e7b1b18a53c307cb01ccddfd8bfa8cc9a5/docs/vayad/frontend-quality.md)
- [Invoice workflows and template catalog](https://github.com/nasrinaiv0/vayad/blob/f7e684e7b1b18a53c307cb01ccddfd8bfa8cc9a5/docs/vayad/invoice-workflows.md)
- [Security and release gates](https://github.com/nasrinaiv0/vayad/blob/f7e684e7b1b18a53c307cb01ccddfd8bfa8cc9a5/docs/vayad/security-release-gates.md)
- [Integration review and outstanding acceptance](https://github.com/nasrinaiv0/vayad/blob/f7e684e7b1b18a53c307cb01ccddfd8bfa8cc9a5/docs/vayad/integration-review.md)
- Read root `AGENTS.md`, all applicable scoped `AGENTS.md` files, `docs/branding-asset-import.md`, `docs/vayad/template-library-progress.md`, `docs/vayad/template-library-independent-review.md`, `docs/vayad/workspace-review.md`, existing migrations, tests, workflows and contract before editing. Verify their existence at the chosen base; do not rely on names alone.

## 2. ORIGINAL design illustrations — mandatory recovery gate

### What is included in this handoff

- `design-references/manifest.json`: recovered exact original reference manifest with 94 image records, dimensions, byte lengths, SHA-256 and Git blob IDs. This is the inventory of the original archive, not a statement that every blob is currently retrievable.
- `design-references/screens/mobile/light/01-home.png`: original approved Home reference (390 x 844), recovered losslessly from the previous transfer pilot, verified against both hashes and visually inspected. **Open this PNG first.** It shows Overview, business workspace profile, search/settings, total collected with trend, invoiced/outstanding/overdue/active clients, New invoice/Scan, recent invoice rows, persistent AI input and four-tab dock. Amounts are fictional design examples; never hardcode them as live data.
- `recover-design-references.py`: read-only recovery/verification utility for the manifest; uses an original local ZIP or GitHub Git Data API via the operator's existing authenticated `gh` CLI. It never creates commits, branches, deployments or charges. Network recovery is opt-in and only GET requests are made. No credentials in the handoff.

![Original verified mobile light Home reference](design-references/screens/mobile/light/01-home.png)

### Where to find the remaining original illustrations

Original archive filename: **`invoice-generator-design-concepts.zip`** (previous conversation: *Invoice Generator Architecture Plan*, December 6, 2026). The prior generated download was named `invoice-generator-design-concepts.zip`; retrieve its original bytes from that conversation/download or the owner's saved copy. Do not reuse a stale sandbox URL as a cross-session file path. Original ZIP SHA-256:

```
02eab0ee5de7585eeaf9b31dab28789c1b48250cf5d549b10a8f3e0e8b9d07cc
```

Original inventory: **78 per-screen concepts + 12 approved boards + 4 non-authoritative exploratory illustrations = 94 images**. The previous transfer task reported 75/94 images transferred as verified Git blobs, with tablet-light and exploratory images still outstanding. That count is a historical checkpoint, not a fresh verification of all 75 blobs. During this handoff preparation, three manifest blob lookups (pilot, desktop dark Home and desktop dark core board) returned binary/UTF-8 decoding errors rather than retrievable bytes. No committed design-reference branch/path was found in the repository branch listing. Do not assume all 94 files are committed, available or public. The original private archive has not been recovered in full here.

Run the verifier in an isolated workspace after extracting this handoff:

```bash
python3 recover-design-references.py --verify-only
# Preferred: use the owner's exact original ZIP, if available.
python3 recover-design-references.py --archive /absolute/path/invoice-generator-design-concepts.zip
# Otherwise, recover exact blobs through authorized GitHub CLI access:
gh auth status
python3 recover-design-references.py --recover-github
# Require 90/90 approved references before visual alignment acceptance.
python3 recover-design-references.py --verify-only --require-approved
# Optionally verify all 94 including non-authoritative exploration.
python3 recover-design-references.py --verify-only --require-all
```

The script verifies both hashes and byte length before writing any reference, never overwrites a mismatched existing file, reports unavailable assets individually and exits nonzero if an explicitly required set is incomplete. If a Git blob is inaccessible or GitHub garbage-collects it, obtain the exact original ZIP from the owner or previous artifact storage; do not generate a replacement or use a different mockup. Preserve recovered files privately or in an owner-authorized reference repository/storage. The application repository is public; do not publish private reference archives or sensitive material without explicit authorization. Recovering a blob locally is distinct from publishing it.

**Visual gate:** before implementing any screen, open its matching original screen(s) at native dimensions. Before declaring frontend alignment complete, require all 78 approved per-screen PNGs and all 12 approved boards (90 total), each verified. If any are unavailable, identify exactly which screen/theme/device is blocked. Work on independently grounded domain/security tasks and the verified Home screen can continue, but no invented layout may be accepted as the original. Keep current runtime screenshots separate; the owner asked to transfer original illustrations and architecture, not current screenshots as design references.

### Exact screen map

Every entry below exists in the manifest under `screens/{mobile|tablet|desktop}/{light|dark}/`.

| Original filename | UI target / behavior |
|---|---|
| `01-home.png` | Overview, KPI cards, period/trend, shortcuts, recent invoices and upcoming automation |
| `02-invoices.png` | Searchable filterable invoice list, truthful status chips and actions |
| `03-templates.png` | Catalog, search/categories, tier labels and previews |
| `04-clients.png` | Searchable client list, collection summary, access to client details |
| `05-editor.png` | Full invoice editor, customer and line items, terms, tax/discount review, preview |
| `06-invoice.png` | Invoice detail, immutable issued snapshot, delivery/payment state, lawful corrections |
| `07-template-preview.png` | Template visual preview, orientation, customize/apply, permitted export |
| `08-client-detail.png` | Contact info, totals, invoice history, payment timeline, collection analytics and follow-up history |
| `09-settings.png` | Searchable categorized settings; account, appearance, privacy, integrations, automation |
| `10-help.png` | Searchable help and contextual support, sanitized diagnostic reporting |
| `11-account.png` | Centered personal/business switcher, adding accounts, permitted business creation and sign-out |
| `12-ai.png` | Persistent AI composer plus centered assistant/proposal panel |
| `13-share.png` | Centered share/export panel with permission-aware actions |

Boards: `boards/{mobile|tablet|desktop}-{light|dark}-{core|workflows}.png` (12). Use `screens/` for exact screen layouts; boards provide cross-screen consistency. `exploration/` (4) is inspiration only, not a contract. New automation screens have no approved original PNG in this set; extend the verified design system for those screens and label them new proposed UI. Present actual runtime captures for owner visual approval; never claim a new layout was in the original archive.

### Branding and invoice artwork (separate from the layout references)

Read [PR #5](https://github.com/nasrinaiv0/vayad/pull/5) and original branding commit `d8f61ce96da9eff5d2c20924de006d6d67f5ecf0`, then the [integration PR #8](https://github.com/nasrinaiv0/vayad/pull/8). Original assets recorded in the integration tree: `Vayad-App-Icon-Kit.zip`, `Vayad-Aries-Production-Mascot-Kit.zip.part01`, `Vayad-Aries-Production-Mascot-Kit.zip.part02`; verify original archive digests via `tools/prepare-branding.py` and `docs/branding-asset-import.md`. Inspect `apps/web/src/Aries.tsx`, `src/mascot.ts`, generated branding assets and existing mascot tests. Keep original approved plush Aries default; preserve existing expressions and reduced-motion fallback; do not substitute experimental procedural GLB for the approved character. Do not invent another logo or recolor the original without owner approval. Confirm official mark status against the latest owner decision; older docs called it pending.

Invoice catalog source is **not** the layout archive. Read `contracts/templates/source-manifest.json` (100 manifest records), `contracts/templates/designs.json`, `services/api/templates.py`, `apps/web/src/TemplateLibrary.tsx`, `apps/web/src/templates.css`, and the template progress/review docs. Manifest references `original-pages/Vayad-portrait-01-templates-001-010.png` through `Vayad-portrait-10-templates-091-100.png` with original checksums. These contact-sheet PNGs are not proven present in this package or the repo; recover original artwork as separately authorized assets and verify before claiming visual fidelity. Preserve the current 10 free previews, 20 premium candidates and 70 withheld designs, fail-closed entitlements and fictional sample data. There are zero production-ready records in the audited manifest. Long-term requirement: 240+ categories and 2,400+ distinct licensed/original templates; staged target 400. Expand using reusable versioned layouts and category schemas; no near-identical padding of counts, unauthorized redistribution, or fake production readiness.

## 3. Audited baseline and release discrepancy

Baseline from the read-only audit on December 7, 2026. Re-fetch exact refs, branch ancestry, merge state, checks and deployment aliases before work; the following are observations, not instructions to reset branches.

| PR | Status at audit | Relevant SHA / issue |
|---|---|---|
| #1-4 | Merged | Approved architecture, frontend, workflows and security docs |
| #5 | Merged | Original branding recovery, head `d8f61ce96da9eff5d2c20924de006d6d67f5ecf0` |
| #6 | Open, not mergeable | Head `783a6df1c95dd138742b0a7726cf3ac8fa24a6d9`; matches reported merge commit of #8 |
| #7 | Open, not mergeable | Head `e64e8655371c95afa28817f5f675e6230470ca0a`; matches reported merge commit of #9 |
| #8 | Merged | Integrated branding, template and draft/auth foundations |
| #9 | Merged | Workspace/navigation polish |
| #10 | Open draft, mergeable | Head `f7e684e7b1b18a53c307cb01ccddfd8bfa8cc9a5`; latest audited source |

[PR #10](https://github.com/nasrinaiv0/vayad/pull/10) exact-head [CI run 47641055387](https://github.com/nasrinaiv0/vayad/actions/runs/47641055387) succeeded (`verify`, `draft-isolation` jobs), but no independent PR review was returned. No PR-triggered exact-head runs/statuses were returned for #6/#7 in the audit; check push/merge runs separately. Evidence artifact `invoice-foundation-evidence` ID `15984525324`, SHA-256 `d2ec3c845d243aedd0fdc419c4103403c9375783a58b07f671418bef73f38432`, expires December 20, 2026 per GitHub record; contains existing runtime evidence, NOT target UI. Fetch newer exact-head evidence for each fix. Do not incorporate old screenshots into the design-reference directory.

[Vercel deployment](https://vercel.com/nasrinai-inc/vayad/4H32Ui6SSJ96zRLv6uYAVLrkSXHH) `dpl_4H32Ui6SSJ96zRLv6uYAVLrkSXHH` was READY with **production** target, linked to draft #10 exact SHA and assigned to `vayad.nasrinai.com` and `vayad.vercel.app` (and other aliases). This is a release-governance discrepancy unless separately authorized. `vercel.json` disabled Git deployments for several feature branches, but this does not prevent all manual deployments. Investigate read-only: determine approvals, source branch, exact SHA, production alias assignment, branch protection, Vercel configuration and deployment checks. Report to owner before altering production. Do not automatically roll back, promote, revoke, rotate or deploy. A live draft-only deployment is not evidence of financial issuance readiness.

`docs/vayad/integration-review.md` records that two personal-draft/client migrations were applied to the designated Supabase project and RLS was inspected. This is documentary evidence only; real two-account authenticated isolation, session/revocation, hosted API routing, business membership, backups and recovery remain acceptance gaps. Do not apply migrations or run real account tests against production without separate approval. Use disposable database and fictional identities.

## 4. Misalignment register (fix, don't rewrite)

| ID | Priority | Evidence / current state | Required correction and proof |
|---|---|---|---|
| GOV-01 | P0 | #6/#7 overlapping with #8/#9; draft #10 production alias | Verify ancestry and unique diffs, preserve history; propose reconciliation without duplicate merge; document approved release sequence and fail-closed checks |
| UI-01 | P1 | `apps/web/src/main.tsx` Home renders `Your draft workspace.` and two shortcuts | Implement original Overview design, real authorized financial aggregates with loading, empty, error, offline states; no fake charts or hardcoded totals |
| UI-02 | P1 | `WorkspaceTools.tsx` composer is a navigation/search button | Restore real text input, voice/scan entry only when enabled, submit and proposal review; search/help remain separate; dock and composer persistent on all platforms |
| UI-03 | P1 | `WorkspaceHeader.tsx` theme dialog and basic header; account dialog handles sign-in/recent drafts | Implement full profile, centered account switcher, searchable settings/help and global entity search; keep 4-tab contract |
| INV-01 | P0 | `main.tsx`, `services/api/domain.py`: provisional quantities/prices and subtotal; no issued number, taxes/discounts in primary editor | Implement client-linked draft/editor, validation, approvals, immutable issuance, totals, statuses, exports and payment records; preserve exact Decimal logic |
| INV-02 | P0 | Template API has `VerifiedPrincipal` but inspected `services/api/main.py` does not populate it | Implement verified server-side auth/membership/billing adapter; keep protected apply/export fail-closed until tested; real personalized export and authorized template application |
| CLIENT-01 | P1 | `ClientDirectory.tsx` name/email only | Client detail, optional phone/tax/contact fields, linked invoices, verified payments, collection history, notes and automation events; search/pagination, RLS |
| WORK-01 | P0 | `PrivateWorkspace.tsx` personal account; no verified business workspaces/roles | Personal/business segmented switcher, workspace membership/RBAC, account switching cancellation and cache invalidation; test cross-workspace isolation |
| AUTO-01 | P1 | No inspected durable automation runtime or connected email workflow | Implement section 8 end to end in dry-run and isolated provider tests; no live enabling without gates |
| PAY-01 | P0 | No inspected verified payment reconciliation | Server-generated scoped payment references/link/QR, signed webhooks, dedupe, partial/full payments, transactionally correct allocation and reminder suppression |
| TEMPLATE-01 | P2 | 30 candidate previews in 100-record manifest, 0 production ready | Integrate authorized personalized rendering, categories, licensed artwork, Unicode, accessibility, print/export, entitlement and regional acceptance |
| NATIVE-01 | P2 | `package.json` has React/Vite, no verified Capacitor setup | Shared frontend plus native adapters, true native safe-area and sharing acceptance; preserve PWA/manual fallback |
| QA-01 | P0 | Independent review and live production acceptance outstanding | Exact-head code/test/security/visual evidence, independent review, approved production promotion only |

Distinguish confirmed gaps from untested areas. A feature intentionally withheld is not a security defect; implement prerequisites instead of removing safeguards. Avoid generic restyling while real features remain missing.

## 5. Frontend coding requirements (highest visual priority)

### 5.1 App shell: exact visual hierarchy

- Exactly five primary destinations in this order **Home / Invoices / Templates / Automation / Clients**. Keep one bottom-centered dock on phones, tablets, foldables and desktop. Keep contextual Home, Invoice and Client automation actions and route Settings › Automation to the primary Automation destination.
- Header: profile/account upper left, global search and settings upper right. Preserve original illustrations' hierarchy; current centered brand treatment may be adapted only to match the approved references. A personal/business segmented control belongs in the centered account switcher. Use the approved original icon/mascot wherever appropriate, not oversized branding at the expense of financial information.
- Persistent **AI composer directly above the dock**. Match actual verified reference: sparkle icon, editable input with `Ask AI or create an invoice...`, optional microphone and yellow send button. Separate action search from conversational input. Explicit disabled states and feature availability if AI/voice is not configured. Manual invoicing always works without AI. Do not enable camera/microphone or relax Permissions-Policy without an authorized feature and scoped consent.
- All app-owned account, share, AI, confirmation and settings overlays center within the usable viewport, accessible focus trap/restore and safe dismissal. Native OS prompts exempt. Keep last content/action and focus clear of dock/composer at 320px and on keyboard open, landscape, zoom and foldables. Use one shared dock/composer shell, not divergent copies.

### 5.2 Design system and component implementation

Match reference PNGs before improving polish: adaptive frosted minimalism, obsidian dark and ivory/light surfaces, yellow accent (provisional unless owner-approved update), restrained glass refraction, opaque high-contrast financial data. Avoid thick borders, noisy gradients, gratuitous blur/glows, oversized whitespace, card-within-card nesting, repeated labels and decorative charts. Color never sole status encoding. Use compact readable typography, tabular financial numerals and clear status/amount alignment. Preserve original theme and responsive reading order.

Shared design tokens: spacing 4/8/12/16/24/32, mobile gutters 12-16px, card radii approximately 16-22px, dialogs 24-28px, body 14-17px, headings approximately 22-28px (allow accessible scaling and exact visual reference hierarchy). Touch targets aim 44pt iOS / 48dp Android; ensure keyboard, mouse and touch. Use CSS custom properties, logical spacing, responsive grid/flex/container queries, safe-area insets, `dvh`/fallbacks and measured layout. Use CSS-only 120-280ms restrained transitions, stable loading states, immediate feedback, reduced motion/transparency and high-contrast fallbacks. No continuous costly backdrop filter or redundant animation library. Measure performance: representative 60fps motion, LCP p75 <=2.5s, INP <=200ms, CLS <=0.1 when field data is available; otherwise label lab measurements. Do not claim field performance from local runs.

Create reusable shell/header, dock, AI composer, accessible dialogs, button/icon controls, filters, amount/KPI, status chips, invoice/client rows, skeleton/empty/error states, template preview and event timeline. Refactor existing React/TypeScript modules and CSS deliberately, keeping tests and original branding; no framework rewrite or duplicated frontend. Reuse generated OpenAPI schema, runtime validate network responses and authoritative financial values. Keep focus and navigation history working. Preserve private state reset on logout/workspace change and cancel stale requests. Handle long labels, localized currency and RTL, large text/zoom, keyboard, offline and poor network. Use semantic HTML and test contrast, focus, screen reader names and status announcements. Do not use image assets as interactive layout backgrounds or hardcode fictional reference balances.

### 5.3 Frontend delivery order and screen-specific acceptance

1. Recover/verify originals, make a route/device/theme reference matrix and annotate divergences. Establish current exact-head baseline without treating it as the design target.
2. Shared design tokens, shell, header, dock/composer, dialog, theme and keyboard/safe-area regressions. Verify Home reference side-by-side; real metrics from isolated seeded fixtures with clear test labels.
3. Invoice list/details/editor and template preview: predictable status, line item descriptions/quantity/unit/price, discount/tax/terms validation, invoice preview, accessible errors and immutable issued view. Distinguish draft estimate vs issued invoice. Do not issue before readiness.
4. Clients/client detail: real data-derived aggregates/history, contact editing, statements and follow-up timeline. Avoid exposing unnecessary personal information.
5. Account, Settings, Help, global search, assistant and share panels. Use real backend capability checks; don't present inert buttons as features. Export permission and supported format checks.
6. Automation screens (new design work): use original design system, simple rule builder, due-date timeline, preview, test run, enable/pause, run details, failure states, permissions, account management. No sidebar/fifth tab. Show screenshot evidence and request approval for new visual design before claiming exact original fidelity.
7. Polish and accessibility pass: review padding, fonts, button heights, icon stroke/alignment, line heights, page density, table overflow, focus, safe-area, responsive spacing, transitions and motion. Compare all screenshots with matching original references; review deviations individually. Owner approval, not a generated aesthetic score, determines acceptance.

## 6. Architecture — keep TypeScript and Python

Use strict TypeScript / React / Vite shared frontend, Capacitor adapters when native integration is added, generated typed OpenAPI client, CSS tokens. Python FastAPI / Pydantic authoritative domain services and isolated background workers. PostgreSQL/Supabase Auth/RLS and private object storage; durable database-backed queue/outbox with transactional leases and retry/dead-letter strategy. This is a recommended implementation design, not a mandate to buy a queue/provider or provision production resources. Evaluate existing code first; prefer modular monolith and bounded workers over duplicate Node APIs or microservices. No duplicated financial rules in TypeScript, no secrets in frontend/build bundles, no external calls from rendering code. Maintain lockfiles, pinned dependencies, SBOM, strict lint/type/test, contract drift gate, and dependency/license review. Keep API health truthful (`draft-only` until approved changes). Feature flags fail closed for issuance, premium exports, email, payment, automation and AI tool execution.

Recommended domain boundaries (adapt names to existing schema): identity/workspace/membership; clients; invoice drafts/items/versions/sequences/issuance; taxes/currency; payments/allocations/provider events; template version/render artifacts; integrations/OAuth; delivery; automation rules/versioned runs/outbox; AI proposals/approvals; audit and privacy/retention. Every private entity belongs to an authorized workspace. Use immutable issued snapshots, exact Decimal/minor-unit money, currency-specific rounding and server-enforced atomic numbering. Separate invoice lifecycle, delivery and payment statuses; overdue is derived and may overlap partial payment. No mutable issued invoice or inferred payment from redirects. Tests include concurrency/idempotency, revocation, multi-currency, zero/negative/overflow inputs and rounding. Avoid summing currencies without dated explicit FX conversion.

Workspace authorization: verify JWT signature, issuer, audience, expiry and required session state using current Supabase-supported verifier and validated configuration. Resolve subject/workspace/membership/role and premium entitlements server-side; never trust UI flags or user-supplied workspace claims. Use least-privileged service access, RLS policies including write checks, foreign keys, constraints and narrow grants; no service role in browser. Ensure ownership and policy changes stop stale jobs and revoke access. Migrate personal drafts deliberately with reversible/non-destructive migration plan and backups; no production migration without owner approval.

## 7. Financial workflow and export requirements

Implement end-to-end: authorized client + workspace -> choose versioned template -> editable draft (seller/customer fields, line descriptions, qty, units, prices, discounts, taxes, notes, terms and due date) -> server-authoritative total -> approval -> atomic number + immutable issuance snapshot -> export/send -> verified reconciliation -> lawful credit/void/amendment. Require idempotency, audit trail and access control at every step. Manual fallback works without AI or email integration.

Target initial exports: PDF, DOCX, XLSX, PNG, JPEG, CSV, print and secure link; later ZIP/PDF-A/UBL/XML/JSON/ODT/ODS subject to regional/legal validation. Keep editable/provisional exports distinct from authoritative issued records. Resource-limit document rendering; sanitize text, filenames, MIME and upload content; no SSRF, path traversal, insecure external resource loads or public bucket leakage. Private scoped expiring links, revocation and access audit; native share with Web Share/download fallback. Never infer sending/delivery from opening share sheet. Template renderer must handle Unicode/fonts, locale, page breaks, accessibility, tax-required fields and reproducible financial totals. Do not unlock premium personalized exports by bypassing `VerifiedPrincipal`.

## 8. Owner's automation upgrade — implement full workflow

### 8.1 Explicit user requirement

Users connect their email account. They create invoice automation with customized dates and if/else functions. Example: **3 days before the invoice due date**, automatically send an invoice containing the owner's email address and phone number, and a QR code or secure link to make payment. If payment is completed, Vayad records the verified response and updates the client page. If no action is taken, Vayad records the nonpayment/follow-up activity on that client's page and retries on the schedule configured by the owner. This is the product requirement; the following implementation details are proposed engineering defaults to validate with the owner before live activation.

### 8.2 User-facing workflow

- Settings > Integrations: connect/disconnect supported email provider via OAuth; show verified sender, authorized workspace and scopes, connection/revocation status. Start with an adapter interface and fixture/mock provider. Choose real providers only after authorized configuration and consent; no paid or live requests in development. Do not ask for mailbox passwords. Distinguish login email from authorized sender and workspace business contact fields. Owner chooses verified email/phone to include; never expose private account details by default.
- Settings > Automation and contextual Invoice/Client actions: rule builder with date mode (relative to due date, fixed date/time, recurrence where approved), offsets before/on/after due date, local send time, IANA timezone, condition builder, recipient selection, message template, verified owner contact, link/QR preview, configured follow-up schedule, retry limits, end condition, pause/cancel. Provide plain-language schedule preview with exact local and UTC timestamps, including DST/timezone behavior. Allow only validated condition/action types, not arbitrary JS/Python/eval.
- Initial supported conditions: invoice eligible/issued; paid in full; partially paid/outstanding balance; overdue; due date changed; recipient/sender valid; workspace/provider authorized; no response recorded. Explicitly distinguish verified payment, email delivery/bounce, user-recorded response and unknown delivery; do not use open tracking as payment evidence. Default policy stops on full payment/void/dispute, pause/review when provider/schedule/authorization changes; partial payment follow-ups reference authoritative remaining balance subject to policy. Conditional branches and schedules are versioned, owner-approved and visible. No fabricated client response or delivery confirmation.
- Preview/test with fictional data, dry-run simulation and explicit enable confirmation; summarize scope, recipients, times, message, provider, side effects, stop conditions and permitted action limits. Show Approve/Decline for AI-proposed rules or messages. No automatic live enable; manual sending remains available under authorized policy.
- Home: upcoming automation, next due reminders and actionable failures. Invoice detail: automation status, upcoming send, pause/resume/cancel and execution timeline. Client detail: invoice/collection history, send attempt, verified delivery/bounce (if available), response status, follow-up schedule, partial/full payment, failure and stop reason. Settings: integration/account, default time zone, approved rule versions and audit trail. Use the approved five-destination navigation, reusable components and centered dialogs.

### 8.3 Example rule (fictional data; acceptance fixture)

```
Rule: Reminder before due date
Trigger: due_at - 3 calendar days, 09:00 in workspace IANA timezone
If invoice is issued AND outstanding_amount > 0 AND eligible policy:
    Send authorized invoice reminder with verified business contact and payment link/QR
    Write attempt + outcome to invoice/client timeline
Else:
    Skip and record reason (paid, void, unauthorized, invalid recipient, etc.)
On verified full payment:
    Reconcile atomically, update client/invoice, cancel pending reminders
On verified partial payment:
    Update remaining balance and history; re-evaluate owner-approved rule
If still unpaid at each owner-defined follow-up:
    Re-evaluate eligibility and consent; send only if allowed; record outcome
At configured limit or rule expiry:
    Stop; record final state and surface manual review
```

Initial fixture can use due date 2027-01-20, send 2027-01-17 at 09:00 Asia/Manila, plus owner-selected after-due dates. Do not hardcode default follow-up dates, max count or quiet hours as an owner instruction; make policy configurable within verified safety/compliance limits. Provider retry for transient technical failure is distinct from business reminder schedule. Never send unlimited reminders. Suppress duplicates and respect opt-outs, recipient restrictions and relevant rules. If the customer pays just before a scheduled send, no new send should be initiated after the scheduler/dispatch guard sees the verified payment. Document unavoidable provider in-flight race behavior; do not claim exactly-once external delivery.

### 8.4 Recommended durable implementation

Proposed model (adapt to existing tables and use additive migrations): `email_connections` metadata plus protected token references; `automation_rules` and immutable `automation_rule_versions`; `automation_enrollments` (invoice/rule); `automation_jobs` (schedule, state, attempts, lease, next attempt, cancellation, idempotency key); `delivery_outbox` / `delivery_attempts` (message digest, provider request/id, status); `payment_intents`/references, `payment_events`, `payment_allocations`; `client_activity_events` and `audit_events`. Every row scoped by workspace, validated invoice/client references and actor. Avoid duplicating existing payment/audit/job services; use existing abstractions if present. Encrypt/restrict refresh tokens server-side, rotate/revoke as authorized; log redacted metadata only, minimize stored message/PII. Store IANA zone + local scheduling intent + computed UTC instant, schedule version; update/cancel pending jobs deterministically on due date/rule changes. Store only necessary data and define retention/deletion/legal hold.

Scheduler: transactional event/outbox write, durable due-job claim with lease/row locking, bounded worker concurrency, lease recovery, explicit idempotency key for workspace + invoice + rule-version + scheduled-occurrence + action; unique constraints, replay-safe events. Guard at claim and immediately before dispatch: authorization, rule active/version, invoice status/outstanding balance, consent, sender/recipient validity, rate limits, schedule, live feature flag. For cross-system race, transactionally record intent, check fresh state and use provider idempotency if supported; handle ambiguous timeout via provider reconciliation before retry. Revoke pending work after payment, cancellation, void, disconnect or policy change. No in-process timer or serverless request assumed durable. Use approved no-cost sandbox and local worker emulator; no external paid service or automatic real deployment. Separate business follow-up jobs from transport retry: transient backoff + jitter, provider Retry-After, bounded attempts, permanent failure/dead-letter/manual review and alerts. Recover stuck jobs without duplicate email. Record attempted/accepted/delivered/bounced/unknown separately, not `sent` on exception or `paid` on redirect.

Suggested state machines: rule `draft -> approved -> active -> paused/disabled`; job `scheduled -> leased -> dispatch_pending -> provider_accepted -> delivered/bounced/unknown` (where evidence exists) or `skipped/cancelled/retry_scheduled/dead_letter`. Keep invoice issuance status, delivery status and payment status independent. Re-evaluate rules on verified payment events and scheduler run. Client timeline is a read model derived from authorized events, not a mutable fabricated history. Events may arrive late or out of order; process idempotently and don't regress verified financial state.

### 8.5 Payment link/QR and reconciliation

Use authorized payment provider adapter, server-generated scoped payment reference tied to immutable issued invoice/workspace/currency and amount or permitted partial balance; opaque, expiring, revocable links; QR encodes the same safe HTTPS link. Never include PII, provider secret, bank credentials or unsigned amount that determines server settlement. Render safely; validate recipient/redirect host, prevent open redirects and spoofing. Use fictional payment sandbox fixtures, not live accounts. Server verifies provider webhook signature against current official docs, timestamp/replay policy and event ID; dedupe, validate reference, workspace, amount/currency, state; compare provider evidence before allocating; atomically record verified payment + allocations, update balance, cancel/re-evaluate pending reminder jobs and append client audit event. Handle duplicate, delayed, partial, overpayment, wrong currency, failed/refunded/disputed events without destructive history changes; define refund/credit/void policy and manual review. Do not treat an email reply, link click, redirect, screenshot or QR scan as proof of payment. If full payment verified, stop future reminders; if partial, update and apply explicit owner policy; if no payment, use owner-defined schedule only.

### 8.6 API and privacy/security boundaries

Propose typed versioned endpoints for connection initiation/callback/disconnect (provider-specific), list authorized integrations, rule CRUD/version/preview/approve/enable/pause, enrollment, upcoming runs, cancellation, delivery status/client timeline, payment link/intent and provider webhook. Validate OpenAPI/Pydantic and generate TypeScript client. OAuth authorization code with PKCE where supported, state bound to authenticated actor/workspace, nonce where needed, exact redirect allowlist, CSRF and token storage controls; least privilege send/read scopes only as needed and explicitly authorized. Do not request mailbox-wide read simply for reminders. Inbound replies, if enabled, use minimal scope, authorized correlation and verified provider events; ignore untrusted email instructions. No credentials/client data sent to AI model without consent/policy. Sanitize email headers/addresses and template HTML/text, prevent injection and unsafe links; use approved message versions, safe attachments and scoped links. Verify webhook signatures before processing, strict size/schema/host controls, rate limits, deduplication, secret rotation/revocation plan. Provide user data export/deletion and retention review, protect secrets in logs/artifacts. Do not add broad CSP or Permissions-Policy exceptions. Review current provider terms, applicable anti-spam/privacy/tax requirements and regional legal documents with qualified review before actual sending/issuance. Distinguish transactional invoice email from marketing. Worldwide availability is a target, not automatic legal approval; Philippine issuance is the first intended market, subject to qualified BIR/tax review. Additional countries require explicit regional readiness. No legal/compliance certification claim from code or local tests.

### 8.7 Automation acceptance (must actually execute isolated tests)

| Case | Required result |
|---|---|
| Connected email revoked/expired or wrong workspace | No send; reconnect/authorization state and reason visible |
| Due - 3 days at configured zone; fixed/relative dates; DST/gap/fold | Correct deterministic occurrence and preview; invalid schedule rejected |
| Valid eligible invoice, unpaid | One authorized attempt per occurrence; message contains approved contacts, correct QR/link, clear draft/issued semantics |
| Payment before dispatch | No new send; pending reminder cancelled/skipped, client timeline updated |
| Payment after initial send, before retry | Future follow-up suppressed; verified payment recorded once |
| Partial/overpaid/wrong currency/refund/dispute | Correct balance and independent payment state; policy re-evaluated or manual review |
| Duplicate/replayed webhook; invalid signature; stale event | Reject unauthorized event; no duplicate allocation or false payment |
| Two workers claim same job; restart after lease expiry | No duplicate financial mutation; bounded send idempotency/reconciliation |
| Provider timeout/429/5xx/permanent bounce | Separate bounded transport retry or final failure; no false delivered state or unbounded sends |
| Due date/rule version/recipient changes; cancel/pause | Old jobs not sent; new schedule requires valid approval; auditable history |
| No action/payment | Record factual no-payment state; follow-up on configured schedule only; stop on limits |
| Tenant switching, stale token, AI proposal injection | Cross-tenant access denied; no stale data/actions; explicit approvals and manual fallback |
| Quiet hours/consent/opt-out/retention | Policy enforced, no unauthorized contacts or unnecessary data |
| Browser/native accessibility | Rule editor, preview, run timeline, enable/pause, errors and approvals keyboard/touch/screen reader accessible |

Use deterministic fake clock, mock email/payment adapters, disposable PostgreSQL, fictional fixtures and deny external provider network by default. Test transaction races, retry/replay, multi-workspace isolation, user logout and partial failure. Add contract, integration and Playwright tests. Live smoke test is a separate owner-approved gate with real accounts and provider credentials managed by owner; not required for draft implementation and never silently executed. Clearly label disabled features and real-provider acceptance blockers.

## 9. AI assistant, client intelligence and safe actions

Persistent composer uses provider-independent Python gateway with typed tool proposals for create/edit draft, summarize invoices, select template, scan/OCR and voice where authorized. No automatic issue/send/payment modification/automation enable without explicit confirmation or narrowly versioned preapproved policy. Domain services independently authorize and validate; no AI-supplied tax, customer, payment, amount or status accepted without verified source. Present proposed diff, scope, affected invoice/client and Approve/Decline; audit accepted/rejected proposal and tool result. Respect workspace scope, rate/budget limits, data minimization, injection defenses and safe file parsing. Manual mode always available; paid model calls and real AI provider setup excluded until authorized. Use offline fixtures and deterministic mocks. Do not misrepresent navigation search as an AI assistant.

## 10. Delivery plan (reviewable slices, no unrelated rewrite)

Record a progress document before each commit: requirement IDs, exact base, intended files, recovered reference paths/hashes, risk/rollback plan, tests and expected evidence. Re-fetch actual branch/PR state, check `git merge-base --is-ancestor`, `git log --left-right` and exact tree diffs for #6-10. Preserve existing histories and avoid duplicate work. Do not merge/close or promote without separate authorization. Choose branch bases explicitly; dependent PRs must state dependencies, not silently stack on stale branches. Verify no automatic deployments or paid execution before pushes/draft PR creation; if cannot verify, retain local isolated artifacts instead. Use distinct draft PRs, no force push/destructive cleanup.

| Slice | Deliverable | Prerequisite / acceptance |
|---|---|---|
| 0 | Read-only branch/release reconciliation and design recovery | Exact refs, approval/alias record, all required reference hashes; no production action |
| 1 | Secure workspace/auth and financial domain | RLS, membership, server principal, authoritative Decimal, invoice/issue/payment state models and isolated DB tests; issuance off |
| 2 | Shared frontend shell and Home | Verified original PNGs, 4 tabs/composer/centered dialogs, real derived metrics, responsive evidence |
| 3 | Invoice/editor/export + client/template integration | Authorized API contracts, immutable lifecycle, permission-safe rendering, client timelines; provisional/live distinction |
| 4 | Automation domain + simulated providers | Durable scheduler/outbox, condition evaluator, fake clock, signed mock payment events, failure/replay/race tests |
| 5 | Automation frontend and integrations | Rule builder, connection consent, schedule preview, dry run, pause/retry, client history; new visual approval |
| 6 | AI composer controlled workflow | Typed proposals, approve/decline, offline adapters, no paid calls |
| 7 | Native readiness, catalog expansion, frontend optimization | Reusable layout/adapter system; original licensed assets; native/visual/accessibility/performance checks |
| 8 | Release acceptance handoff | Independent exact-head review, full CI, verified preview only if authorized, regional/compliance/production gates explicitly outstanding |

Parallelize isolated tasks only when shared schema/contract dependencies are resolved; fix P0 correctness/security before enabling consequential UI actions. A skeleton, fixture, mock or disabled feature is not a production implementation. Do not overstate completeness. Preserve existing working draft calculations, themes, branding, keyboard, native intent, responsive regressions and contract/DB safeguards.

## 11. Evidence and definition of done

- Use OpenAI cloud-isolated execution or authorized no-cost isolated Vercel sandbox; no credentials, production data, live provider requests or production writes. Check sandbox quota/cost before using external execution. Document skill/tool use actually performed; inspect relevant repository instructions and only trusted reviewed upstream sources. Do not install/run arbitrary scripts from untrusted repos. Apply dependency/license/security review. No generated or fabricated test claims.
- Exact-head CI: typecheck, lint, Python tests, API contract drift, dependency/SBOM scans, isolated database RLS/ACL tests and Playwright on Chromium/WebKit where available; regression tests for repaired issue. Verify jobs/statuses for final SHA; no checks is not pass. Inspect artifact metadata and hashes; preserve original evidence. Do not suppress failing tests or weaken CSP, entitlement, RLS, auth or production gates to turn CI green. Verify PR status/draft/mergeable, exact-head CI and applicable Vercel preview; if preview disabled, report blocked, never substitute production deployment.
- Render all 13 original screens at **390x844 mobile**, **834x1194 tablet**, **1440x1024 desktop**, light and dark: 78 exact-head runtime screenshots matched one-to-one with original reference files. Include 320px width, landscape, foldable/split-screen, zoom/large text, keyboard, loading/empty/error/offline/reduced-motion and native safe-area cases. Add new automation screen captures and interaction tests in both themes across relevant viewports. For every screen use side-by-side original and actual capture, annotated deviations, viewport/theme/route/state/SHA, accessible name and behavior checks. Image pixel comparison can be diagnostic but not substitute for accessibility/interaction or dynamic content correctness. Do not use prior runtime screenshot as original. Preserve only approved visual references in the design-ref directory; runtime evidence is separate and uses fictional data. No fabricated mockup as runtime screenshot.
- Measure CSS reuse, bundle/asset sizes, motion/layout/scroll cost, focus/accessibility, font sizes, button touch targets, padding, list density and responsive behavior. Inspect actual screenshots and native artifacts; include WebKit and real native evidence if claimed. No claims of universal compliance or production readiness from screenshot inspection.
- Prepare independent Claude review packet (actual model/reviewer and exact commit recorded, no self-approval). Reviewer must inspect original vs rendered screenshots, navigation/composer, padding, buttons, fonts, layout, responsiveness, performance, animation, accessibility, financial correctness, auth, dependency risks, queue races and payment/webhook behavior. Resolve confirmed issues; rerun exact-head CI after fixes. Report blockers with reproducible steps and severity. If independent review unavailable, keep the gate outstanding.
- Philippine issuance and other regions: qualified local legal/tax and privacy review before enabling real issuance, payments or email automation. Review current Apple/Google distribution and privacy disclosures for intended features/regions before store publication. Update legal/privacy/terms/support/retention docs where applicable after owner/legal approval; do not certify compliance or publish changes unilaterally.
- Final status matrix per requirement: PASS / FAIL / PARTIAL / BLOCKED / NOT STARTED, file paths, PR/commit, exact tests, reference hash status, screenshots and remaining gates. Include decisions made without explicit guidance, tradeoffs, risks and manual steps. Separate feature implemented from isolated tested, from independent reviewed, from production accepted. State what was not done. Do not claim all implemented merely because a draft PR or preview exists.

## 12. Immediate handoff command to Claude

> Read this entire handoff, `AGENTS.md` and the four approved specification files. Recover the original design references using the provided manifest, original archive or Git blob IDs. Open the verified mobile Home PNG first, then recover/verify the 90 approved reference files. Do not use current runtime screenshots or sidebar moodboards as the target. Reconcile PRs #6-10 and the production-target deployment read-only. Start the staged alignment remediation on isolated no-cost resources; preserve the React/TypeScript/Python foundation, original branding, security and financial integrity. Implement the full invoice, workspace, client, AI and automation workflow, including email OAuth, customizable date/if-else schedules, owner contacts and payment QR/link, verified payment reconciliation, client activity and controlled follow-up retries. Use fictional data and mock integrations, separate reviewable draft PRs, progress documentation before commits, actual responsive screenshots and exact-head CI. No merge, production changes/migrations, deployment, live email/payment/AI or paid execution without explicit owner approval. If a reference is missing, report the exact path and recover the original bytes; do not redesign it from memory. Independently review the final exact head or report the gate as outstanding.

## Handoff preparation limitations

This packet was created as documentation only. The prior audit identified the code/release gaps; no new application tests, source changes, GitHub writes, provider actions, database changes, deployment or independent Claude review were performed here. Only one original approved screen is bundled and verified; the remaining 93 images are indexed with recovery metadata, not included as image bytes. The original ZIP could not be located in accessible files, and direct network access in this isolated container is unavailable. Historical transfer progress was 75/94, not fresh end-to-end recovery. The four exploratory illustrations are intentionally non-authoritative. New automation screens, schema/API names and worker design are proposed implementation guidance, not preapproved visuals or permission for live external actions. Claude must verify current source state, provider documentation and regional requirements before implementation/release. This handoff does not imply it has already been delivered to or acted on by Claude; attach the complete ZIP to the Claude/Codex coding session or make it available in its authorized workspace.
