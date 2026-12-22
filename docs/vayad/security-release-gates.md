# Vayad security, compliance and release acceptance

## Security
Use least privilege workspace membership roles (owner, admin, billing staff, accountant, viewer) with server-side authorization and database isolation; deny by default. Account switching isolates caches, offline files, jobs, conversations, search results and late responses. MFA/passkeys, secure native storage and biometric local unlock, session revocation, reauthentication for privileged actions. Encrypt transport/storage, rotate keys, never commit secrets, private artifacts and expiring scoped links. Validate uploads, isolate renderers with resource/network restrictions, prevent injection/SSRF/unsafe document parsing, sanitize rich content, defend AI prompt injection and use typed tools with authorization. Optional third-party AI data sharing off by default; collect explicit consent where required. Redacted observability, rate limits, quotas, audit events, backup and restore exercises. Platform owner support access scoped, justified and audited.

## Financial and regional governance
Exact arithmetic, explicit rounding, atomic numbering, concurrency/idempotency tests, immutable issued snapshots, approved corrections, webhook authentication and replay defense, reconciliation. Versioned jurisdiction rules; Philippine BIR/EOPT and applicable e-invoicing, EU VAT/GDPR/EN16931 and national mandates, UK, US, Canada, Australia, Singapore and other markets only after regional verification. Do not advertise worldwide compliance by default. Legal review before regional activation; support lawful records retention and account deletion without misleading promises. Version Terms, Privacy, AI disclosures, processor agreements, retention/deletion, template rights and subscriptions as applicable. Check current Apple and Google Play policies at release. Payment providers are optional and require country/merchant eligibility, signatures and reconciliation. No production payment or publication from planning work.

## TypeScript/Python security gates
Use strict TypeScript and typed Python with validated OpenAPI contracts; authorization, tenant filtering, financial integrity and consequential action policy live on the Python server and database, never solely in client controls. Pin supported runtime/dependency versions and lockfiles; scan npm and Python dependency graphs, native adapters, container images and secrets. Build from least-privilege CI with pinned actions, no production credentials in PR jobs, no execution of untrusted PR scripts with privileged tokens. Run typecheck, lint, pytest, browser/native tests, contract drift and adversarial API checks. Test parser/resource limits, outbound network denial by default for renderers and upload processing, worker isolation, audit redaction, webhook signatures and replay protection. Measure performance and inspect actual screenshots. No unapproved infrastructure, model spending, legal certification or production access.

## Evidence gates for implementation PRs
- Record scope, verified base SHA, design assumptions, test plan and progress before commits. Preserve unrelated PRs.
- Isolated test resources and fictional data; dependency, secrets and authorization scans; no production credentials or migrations.
- Unit/integration/concurrent invoice tests, workspace isolation, export integrity, AI adversarial, automation replay, offline recovery, accessibility and native/browser tests.
- Actual runtime screenshots, interaction and motion evidence for mobile/tablet/desktop, light/dark, focus, keyboard, safe areas and error/empty/loading states.
- Exact-head CI and applicable Vercel preview; inspect failed or pending jobs, resolve reproducible defects, retest. Missing checks are not a pass. No weakening required gates.
- Check architecture, frontend optimization and security; report model/access accurately. A separate reviewer is optional ([owner decision](../../AGENTS.md), 22 December 2026). Document unresolved blockers and obtain the owner's approval. No automatic merge, production changes or release without separate authorization.

Planning PRs have docs-only scope and no runtime results. Do not represent concept images as test screenshots or proposed security controls as implemented.

## Progress and review record
2026-12-06: verified repository access and initial base e289cac514b24f4376b9332564f9575743ea239b. Recovered prepared security requirements and added language-specific supply-chain and API gates. Repository is public; no secrets or private reference assets included. Official logo pending. Runtime verification, independent review and regional legal checks are outstanding. No production modifications.

2026-12-09: Migration 022 prepares the function-grant and policy fixes without
dropping Supabase's `ensure_rls` trigger. CI tests automatic RLS on a new table
and repeats tenant isolation checks. Hosted advisor acceptance, leaked-password
protection, two-account authentication and approved backup recovery remain
release gates. [Migration and rollback procedure](production-runbook.md#2-database-migration-supabase-)
