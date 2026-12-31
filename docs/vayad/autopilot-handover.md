# CLAUDE.md — Vayad Autopilot implementation handover

> **Current handoff · 31 December 2026.** Read and update [HANDOFF.md](../../HANDOFF.md) for each checkpoint. It records the active PR, four pending migrations, verification and the next owner decision. The material below preserves earlier requirements and decisions. Check the [publishing checklist](publishing-checklist.md) before acting.

> **Owner decision, 13 December 2026.** Codex owns all Vayad implementation,
> including every responsibility previously assigned to Claude. This covers
> web, Apple and Android UI, design, motion, performance, testing, debugging,
> engineering, documentation and remaining work. No Claude or Opus session
> is required. Historical assignments and model requirements are superseded.
> Independent review, security and release approvals remain separate.
> See the [responsibility charter](../../AGENTS.md) and [current work record](claude-completion-record.md#13-december--codex-implementation-ownership).

Earlier branch names, role assignments and verification results below are historical. Retain the feature requirements and acceptance checks.

**Handoff date:** 2026-12-07  
**Project:** Vayad (not MOVO)  
**Assigned to:** Claude Code / Claude Opus, acting as implementation lead  
**Status:** Implementation requested; plan prepared, feature not verified as implemented.  
**Authority:** Complete the approved invoice automation scope in isolated development branches. No production release authorization.

## 0. Claude: execution mandate

Your task is to **finish the feature**, not simply review or restate this plan. Inspect the repository and its existing `CLAUDE.md`, `AGENTS.md`, README, architecture/design references, current branches, PRs, CI and progress records. This is an additive feature-specific handoff, not permission to replace repository-wide instructions. If a root `CLAUDE.md` already exists, preserve it and link this document from it on the appropriate approved branch. Respect existing release holds and independently reviewed candidates; do not assume older PR numbers or heads are current. Keep prior work, historical evidence, snapshots, branding and entitlements intact.

1. **Discover:** Record actual repository, base/head SHAs, relevant open/draft/merged PRs, existing implementations, design assets, dependency and release boundaries. Locate approved Vayad layouts and illustrations in the repository and earlier design handoffs. Record exact paths and hashes; if missing, mark blocked and do not substitute invented artwork. Reuse the established frontend and Python backend; avoid duplicate services, routes, tables, queues and UI components.
2. **Plan before coding:** Produce a concise architecture decision record, state machine, tenant permission matrix, data model, API contracts, execution/cancellation semantics, responsive screen map and 5-line design brief. Record proposed changes and test strategy in the repository's progress log before each commit. Identify provider and operational prerequisites separately from work that can be completed offline.
3. **Implement in dependency order:** A–F below are feature slices, not existing PR numbers. Deliver real connected-account adapters, a durable conditional automation engine, payment integration adapters and a working client history rather than static screens or mocked production success. Use deterministic local fake providers to develop and exercise the entire lifecycle without credentials or money. Leave live functionality fail-closed behind explicit authorization and reviewed configuration; no real email or real payment while testing. Make bounded, test-first fixes when reproducible defects are found.
4. **Deliver world-class frontend:** Follow the approved Vayad reference layout, responsive design tokens and original branding. Do not import MOVO styling. Use the approved five-destination dock (Home, Invoices, Templates, Automation, Clients), mascot, AI composer and approved invoice templates. Implement working schedule editing, branching, simulation, consent, activation, pause/resume, exceptions, client history and portal flows. Optimize padding, fonts, button hierarchy, contrast, responsive layouts, touch targets, keyboard focus, safe areas and motion. Use fast interruptible transform/opacity transitions, reduced-motion alternatives and accessible non-drag interactions. Keep public payment UI minimal and trustworthy. Produce actual rendered screenshots at 320/390/430 px phone widths, tablet and desktop in light/dark modes and representative loading/empty/error states; inspect and fix clipping, overflow and dock overlap. Label conceptual previews separately from real screenshots.
5. **Validate:** Use isolated cloud execution and synthetic data. Run strict TypeScript and Python checks, unit/integration/browser tests, isolated DB migration and concurrency tests, dependency/license/SBOM and secret scanning, API schema drift, accessibility and measured frontend performance. Check actual exact-head CI and PR state, inspect failed jobs and fix reproducible issues without weakening gates. Record commands, outcomes, commit IDs and evidence paths. Verify Vercel configuration/status read-only; do not push, create a PR, rerun a workflow or deploy until automatic builds, paid execution and signing risks are ruled out. If safe remote publication cannot be proven, retain local commits/patches and document the blocker. Never merge or deploy to production, provision paid infrastructure, run live migrations, sign or publish without separate owner authorization.
6. **Review and finish:** Obtain genuine independent review of the exact candidate from an authorized reviewer/model (Claude Opus where available; do not present your own self-review as independent). Instruct the reviewer to challenge financial correctness, tenant isolation, OAuth/webhook security, scheduler crash/race recovery and frontend quality; resolve verified findings and rerun the gates. Update legal drafts, docs, migration/rollback and incident runbooks; preserve legal review and provider approval as launch prerequisites. Deliver a clear completion matrix (passed/failed/pending/blocked), exact-head PR links when actually created, screenshot evidence, unresolved issues, owner steps and recommended next action. No fabricated approval, CI or delivery claims.

### Non-negotiable acceptance scenario

A business owner connects an authorized email account and approves an invoice due January 20, 2027. At 9 AM local time on January 17 (three days before due), the server sends the invoice with the owner's approved business email/phone, PDF and secure payment URL/QR even while the app is closed. If no payment or reply is observed, it records the outcome on that client's page and follows the owner's configurable IF/ELSE schedule. A verified partial payment updates the balance; a verified full payment records the allocation, cancels unsent reminders and optionally acknowledges payment. Pending payment, unverified proof, disputes, extensions, revoked credentials and ambiguous email dispatch outcomes are handled safely. Duplicate deliveries/events, missed jobs, timezone changes and simultaneous payment/send attempts must be tested. No real financial effects during acceptance.

### Definition of done and release hold

All implementation-ready slices are functional in an isolated environment, with real adapters gated and exercised by contract tests; the sample scenario and failure paths pass. No unfinished UI-only placeholders may be described as working integration. Live provider onboarding, OAuth approval, external payment verification, infrastructure costs, regional legal compliance and production deployment remain explicitly blocked until approved and evidenced. A code-complete candidate is not production-ready merely because CI passes. Stop only at a concrete blocker or a completed acceptance gate; document how the owner can unblock remaining steps.

---

## Full approved feature specification

The following is the complete source upgrade plan, retained as the implementation reference. Where it calls for Claude as an independent reviewer, use a genuinely separate reviewer now that Claude is the implementation lead. The execution mandate above governs this handoff.

# Vayad — Smart Automation & Payment Recovery

**Status:** proposed implementation brief; not implemented or approved for production.
**Audience:** Codex / GPT Astra engineering and design agents; independent Claude review.
**Scope:** connected owner email, owner-configured invoice schedules, visual conditional workflows, payment links/QR, verified reconciliation, client activity and operational controls.

## 1. Objective and constraints

Turn Vayad into a reliable invoice collection platform. An owner can connect email, authorize a workflow that sends an approved invoice three days before its due date (or any chosen date), receive payment status, automatically record all outcomes in the client page, and follow up according to owner-defined IF/ELSE rules until the balance is settled or the workflow stops. It must operate with the app closed.

Inspect the actual repository, branch heads, schema, entitlement system, invoice calculations, template engine, and existing pull requests before changing anything. Reuse existing React/TypeScript/Vite frontend and Python/FastAPI/Pydantic/Decimal backend with typed OpenAPI contracts. Preserve the Home/Invoices/Templates/Clients dock, responsive black/white/yellow visual system, AI composer, mascot, template entitlements and server-authoritative invoice totals. Reuse existing auth and database architecture; PostgreSQL is the proposed durable scheduler/store if not already established. Do not invent repo status or reconstruct working code unnecessarily. Keep all unrelated PRs and snapshots intact. No merge, production deployment, live messages, real payments, paid services, or destructive operations without explicit authorization.

## 2. Owner journey and UI/UX

- Account settings > Connected Accounts: Gmail and Microsoft Outlook first, additional business mail adapters after capability review. Show verified sender identity, scope, connection health, last test, reconnect/disconnect, consent and pause controls. Use OAuth, never ask for mailbox passwords. Separate sending from inbox reading permissions. Allow explicit reply-to and sender profile configuration where provider supports it.
- Invoices > New/Edit > Automation: choose client, issue date, due date, finalized invoice revision, verified payment method, send-from address, attachment/link policy, and approved workflow. Show next send in owner timezone; make manual send and schedule distinct. Review recipient, content, amount, dates and branches before enabling.
- Home > Automation: dashboard for scheduled sends, outstanding amounts, overdue amounts, recovered payments, exceptions, connection health, activity and global pause. Keep existing bottom dock; do not add a redundant fifth tab. Amount collected is not automatically attributable to a reminder; label attribution carefully.
- Automation Studio: accessible visual graph and equivalent keyboard/list editor. Trigger, condition, action, delay, stop and owner-review nodes; branch labels, validation, version history, test with synthetic client, future-run preview, reusable templates. Mobile uses stacked cards; tablet and desktop can use split canvas/inspector. Use accessible icons plus text, status colors, reduced-motion transitions, safe-area spacing and responsive typography. No drag-only interaction.
- Clients > Client details: outstanding and overdue balances, invoice list, payment history, timeline with send acceptance/delivery evidence, retries, replies, proof, disputes and status changes; next action, manual override, audit actor and pause per client. Display timestamps, source and certainty. Do not conflate no observed action with deliberate refusal.
- Client-facing invoice portal: mobile-first secure link, invoice number and amount due, business email/phone, PDF, pay now, provider-hosted checkout, dynamic QR where available, payment status, proof submission, extension/dispute/message options. Never expose internal client notes or other invoices. Accessible text fallback for QR.
- Owner approves automation once per workflow version and scope, can pause/stop immediately, test without real delivery, and must reapprove material changes (recipient scope, sender, message, payment destination, cadence, logic).

## 3. Workflow grammar

Triggers: invoice approved, absolute local date/time, issue/due date offset, periodic recurrence, payment event, client message, verified email response (only if authorized and supported), manual run.

Conditions: full/partial/unpaid, pending verification, payment failed/expired, overdue, invoice status, dispute, extension request, client contact validity, reply observed, no observed response in interval, provider connection health, attempt count. Support IF / ELSE IF / ELSE and AND / OR with typed operands, deterministic evaluation, no arbitrary code execution, bounded graph size and bounded loops.

Actions: send invoice with approved template, send balance-specific reminder, send payment acknowledgment, record client activity, notify owner, request review, pause/stop, delay until date/event with timeout, set internal task. No autonomous funds movement, automatic recharging, late-fee application, or due-date modification absent separately approved rules and appropriate compliance checks.

Scheduling: before/after due date, exact date/time, relative to previous action or event, recurring invoice rules as optional extension. Persist IANA timezone and UTC run instant, explicit DST handling, business-day/holiday policies, quiet hours, max sends per period, min spacing, retry cap and final escalation. Define missed-run policy and show upcoming execution times. Recompute future jobs when approved due date changes; cancel stale jobs on version change, deletion or cancellation. Do not silently reset elapsed steps or resend already executed actions.

### Example: due 2027-01-20, PHP 25,000

| Date | Action if eligible |
|---|---|
| 2027-01-17 09:00 | Send invoice, PDF, business contacts, stable payment portal link and QR |
| 2027-01-19 09:00 | Friendly reminder if outstanding |
| 2027-01-20 09:00 | Due-date notice |
| 2027-01-23 09:00 | Overdue follow-up |
| 2027-01-27 09:00 | Final scheduled reminder, then owner review if unpaid |

Example only; owner controls dates, local time, intervals and stop conditions. Full verified payment cancels later collection messages. Partial payment updates remaining amount; pending payment/proof pauses eligible reminders; disputes and requested extensions route to review; expired mail authorization pauses sends; bounced address suppresses contact. Absence of a recorded reply is an observation, not proof of unread email.

## 4. Email and response integration

Use provider adapter interfaces with OAuth authorization code flow, PKCE where supported, state/nonce and exact redirect allowlist, server-only encrypted refresh token storage, least privilege, revocation, scoped sender identity and provider limits. Use Gmail `gmail.send` and delegated Microsoft Graph `Mail.Send` initially; additional read permissions are optional and must pass provider verification and privacy/security requirements. Gmail restricted scopes may require security assessment for server-side storage/transmission. Prefer invoice portal messages and payment events over broad mailbox access. Do not index unrelated messages.

Render sanitized, versioned HTML and plain-text templates with validated placeholders, immutable approved invoice PDF or secure link, business owner email/phone and payment URL. Escape untrusted values; prevent header injection, spoofed From, unauthorized recipients and template HTML injection. Preview/test with fictional data, then enable only on owner approval. Store provider correlation IDs, message status, response event and error classification. Use explicit statuses: scheduled, queued, sending, provider accepted, delivered if evidenced, bounced if evidenced, unknown, failed, skipped, canceled. A provider acceptance is not proof of delivery or reading. Do not require open-tracking pixels or infer human action from automated link scanners.

Inbound responses: optional explicitly authorized mailbox integration or a dedicated verified invoice reply channel. Match replies by thread/reference and tenant; show only invoice-relevant messages. Verify source and inbound attachment safety. Client emails and attachments are untrusted, not executable workflow instructions; AI may classify/summarize with minimal data and confidence, never declare payment or change a contract from email text. Review ambiguous replies. Allow deletion/export subject to retention rules.

## 5. Payment portal and reconciliation

Recommended starting candidates for Philippine merchants: PayMongo Payment Intents/QR Ph and Maya Checkout, subject to merchant onboarding, fees, contracts, sandbox capabilities and regional support. Keep a provider-neutral interface. Each owner connects an eligible merchant account via provider-approved onboarding; payments flow directly to the merchant through licensed/provider-hosted facilities, not a Vayad pooled wallet. Do not assume that either provider supports arbitrary multi-merchant credential handling or all regions.

Email and PDF embed a stable, opaque, revocable Vayad invoice portal URL and a QR encoding that URL. The portal creates or retrieves an invoice-specific hosted checkout or fresh provider QR for the current balance. A dynamic payment QR may expire quickly (PayMongo documents 30 minutes by default), so do not embed a stale one in a reminder sent days earlier. Protect capability links from enumeration, leakage, referrer exposure, search indexing, unauthorized access and abuse; do not mutate state or create payment on GET. Display only necessary invoice data; support expiry, revocation and stronger client verification where required.

Use verified provider webhooks, provider-specific authenticity checks, replay protection, durable event inbox and reconciliation API. Check merchant ownership, expected payment ID/reference, currency, amount, capture/settlement semantics and unique transaction identity. Treat redirects, screenshots, static QR scans and emailed claims as non-authoritative. Manual payment proof needs owner review or trusted transaction reconciliation; mark as pending until verified. Keep a ledger of allocations, partial payments, overpayments, refunds, disputes, reversals and fees, using Decimal/integer minor units and the existing invoice engine. Distinguish captured/paid from settled and refunded. Overpayments and refunds route to review; never auto-refund or restart dunning on reversal without approved policy. When balance is fully paid, commit ledger and cancel remaining collection jobs transactionally, then enqueue acknowledgment if enabled. Receipts/acknowledgments must not be mislabeled as tax invoices or statutory receipts.

## 6. Durable backend architecture

React/TypeScript UI -> typed OpenAPI -> FastAPI domain services -> PostgreSQL (or existing verified durable store) -> scheduler/worker -> mail/payment adapters. Verified payment webhooks -> durable event inbox -> reconciliation -> invoice/payment ledger + client event + workflow state + transactional outbox. Worker process runs independently from browser and frontend deployment. Reuse existing infrastructure and approved resources; do not introduce paid infrastructure by default. Vercel may host frontend/short API ingress where applicable; do not assume it provides a persistent background worker. Select a reliable worker runtime after repository and cost audit.

Proposed entities, to be reconciled against existing schema: owner-scoped connected_accounts (encrypted secret reference, provider, scopes, health); workflow_definitions and immutable versions; invoice_workflow_assignments; scheduled_jobs (run_at, state, lease, idempotency key, attempt); execution_events; email_messages; payment_connections; payment_sessions; payment_event_inbox; payment_ledger/allocations; client_activity; outbox; owner_approval/audit records. Every foreign key and query must enforce tenant ownership. Avoid duplicating existing clients/invoices/payments tables.

Transactional enqueue, atomic claim/lease, heartbeat/recovery, bounded retry with backoff and jitter, dead-letter and owner alerts. Deduplication keys include owner, invoice, workflow version, logical step and occurrence. Separate scheduled follow-up counter from technical retry counter. Recheck invoice balance, current version, owner authorization, pause/dispute/quiet hours and verified recipient before dispatch; serialize relevant state transitions and suppress unsent jobs. A send already accepted externally cannot be recalled; log races honestly. External email cannot be assumed exactly-once: if timeout after dispatch yields unknown outcome, reconcile with provider where possible and otherwise hold for review rather than blindly retry. Idempotent payment events and unique ledger allocations prevent duplicate credits. Periodic reconciliation catches missed or out-of-order webhooks. No open-ended retries or infinite loops.

Proposed APIs (adapt to existing routing conventions): OAuth start/callback/status/disconnect; workflow CRUD/version/validate/simulate/publish/pause; invoice assignment/schedule/cancel; client activity/timeline; invoice portal read and checkout creation; provider webhook ingress; payment proof/review; dashboard metrics. Define schemas and permission matrix before coding; generate TypeScript clients and check OpenAPI drift.

## 7. Security, privacy and compliance

- Tenant isolation, least privilege, secure session and CSRF protections, MFA or step-up for payment destination and sensitive integration changes; audit all approval and override actions.
- Secret manager/envelope encryption, no token in frontend, logs or PR, key rotation, disconnect/revocation, signed webhook or provider-specific source validation plus authenticated API reconciliation, rate limits, replay defense, outbound allowlists, safe file scanning and redacted logs.
- Owner-configurable cadence, suppression list, final attempt cap, quiet hours, client dispute and contact preferences, anti-abuse policy. No threatening collection wording or automatic escalation to debt collection. Do not silently add SMS/WhatsApp; require separate consent/approved provider if introduced later.
- Update privacy policy, terms, data retention/deletion/export and connected-account disclosures; document processors and cross-border transfers. Review Philippine Data Privacy Act, applicable email/collection rules, tax/receipt rules, provider terms and target-region store disclosures. Determine GDPR/other regional obligations before launch; legal review is required, not a claim of universal compliance.
- Hosted checkout to minimize payment data exposure; never store card PAN/CVV; verify PCI scope with provider. Payment processing fee, merchant eligibility and app-store requirements must be reviewed. Keep live integrations feature-flagged off until approved.

## 8. Delivery plan — separate reviewable draft PRs

| PR scope | Deliverables and dependency |
|---|---|
| A: contracts and foundations | Audit repository and existing PRs, document schema/state machine, owner isolation, typed API, migrations for isolated DB only, durable queue/outbox, test fixtures |
| B: connected accounts | OAuth adapters, encrypted credentials, owner consent and test-send sandbox, connection settings, sanitized email templates; depends on A |
| C: visual rule builder and scheduler | Conditional editor, simulation, versioned approval, custom dates/timezones, worker and follow-up logging; depends on A/B |
| D: payments and reconciliation | Provider-neutral interface, secure invoice portal, QR/link, sandbox webhooks, ledger and partial/refund/dispute states; depends on A |
| E: integrated CRM and dashboards | Client activity, outstanding balances, timeline, exception inbox, stop-on-payment, responsive polish; depends on B/C/D |
| F: end-to-end hardening | Threat model, failure injection, accessibility, performance, security/compliance docs, exact-head evidence and independent review; depends on A–E |

PR names are proposed scopes, not actual PR numbers. Use stacked branches or an approved integration branch if dependencies require them. Document progress and exact changes before commits/PRs. Never claim a draft or CI run exists unless verified. Preserve previous PRs. No merge/deploy or real external effects without owner approval.

## 9. Acceptance gates (all mandatory for production readiness)

- Fixed-clock tests for three-day-before trigger, exact dates, timezone and DST, due date edits, business days, quiet hours and missed jobs.
- Full invoice lifecycle tests: no reply, partial/full payment, pending, refund, duplicate/late/out-of-order webhook, proof review, dispute, extension, canceled/voided invoice, stale schedule, paid-at-dispatch race, unknown external send result, maximum attempts and pause/resume.
- Multi-tenant tests: wrong owner, wrong merchant, forged webhook, wrong amount/currency/reference, duplicate payment, OAuth CSRF/revocation, unauthorized workflow publish, token redaction, malicious templates/email/attachments, rate limiting, safe portal capability links.
- Queue reliability: worker restart, lease expiry, concurrent claims, failure recovery, outbox rollback, dead-letter, reconciliation after downtime. No actual charge or external email in CI; use fakes, sandbox accounts and fictional data only.
- Browser acceptance: actual screenshots of mobile/tablet/desktop light/dark, builder editing and keyboard navigation, screen reader labels, reduced motion, contrast, dock safe areas, form error states, QR fallback, client timeline, payment success/partial/pending/dispute. Check responsive touch targets, typography, button hierarchy, spacing and frontend performance.
- Exact-head TypeScript/Python lint/types/unit/integration/browser tests; dependency audits, SBOM, secret scanning, OpenAPI drift, migration rollback/forward strategy and documented operational runbooks. Verify isolated Vercel preview only if configured and authorized. Report actual results, pending gates and blockers; no invented screenshots or pass claims.
- Independent Claude Opus 5.5 review if available and authorized (otherwise document unavailable and require equivalent independent review). Ask reviewer to challenge tenant isolation, money correctness, idempotency, provider compliance and optimize frontend padding, typography, buttons, layouts, responsiveness, accessibility and animation performance. Address verified findings and rerun exact-head CI.

## 10. Decisions and open prerequisites

Proposed: Gmail/Outlook first; PostgreSQL durable job store and separate worker; hosted checkout; stable portal QR; bounded collection cadence; no extra navigation tab; portal-first reply handling; merchant-direct settlement. All need confirmation against actual implementation and infrastructure. Provider onboarding, OAuth review/security assessment, merchant contracts, fees, background hosting, tax/legal requirements, live credentials and legal approval remain unverified. Do not incur costs or enable live traffic merely to complete tests. Keep pricing/entitlements unchanged until owner explicitly decides automation tier limits.

## References (official documentation)

- Google Gmail OAuth scopes: https://developers.google.com/workspace/gmail/api/auth/scopes
- Microsoft Graph permissions: https://learn.microsoft.com/en-us/graph/permissions-reference
- Microsoft Graph sendMail response semantics: https://learn.microsoft.com/en-us/graph/api/user-sendmail?view=graph-rest-1.0
- PayMongo QR Ph: https://docs.paymongo.com/docs/payment-acceptance-qr-ph-api
- Maya Checkout webhooks: https://developers.maya.ph/reference/configuring-your-webhook-for-maya-checkout
- Maya payment states: https://developers.maya.ph/reference/understanding-payment-statuses-in-maya-checkout
- Philippine Data Privacy Act: https://privacy.gov.ph/DATA-PRIVACY-ACT/
