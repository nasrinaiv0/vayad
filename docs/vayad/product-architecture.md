# Vayad product architecture (approved direction)

## Scope
Vayad is a compact, AI-assisted invoicing workspace for individuals, freelancers and businesses. Support iOS, Android, responsive web and tablets; desktop and foldables adapt to available width. Official brand assets remain pending. Architecture and mockups are approved direction; specific dependencies, compliance jurisdictions and production resources still require validation. No application implementation in this PR.

## Interaction contract
Exactly five primary destinations: Home, Invoices, Templates, Automation, Clients. Keep a bottom-centered dock on all screen sizes, including desktop and tablet; no permanent navigation sidebar. Profile is upper left; global search and settings upper right. One persistent AI composer immediately above dock. App-owned account, sharing, AI and confirmation dialogs are centered (native OS prompts may follow platform rules). Personal/business segmented switcher supports switching, adding accounts, authorized business creation and logout. Reset workspace-scoped cached state and cancel stale requests at account change.

## Logical modules
- Home: issued/collected/outstanding/overdue and client counts; period filters, collection trends, recent invoices, shortcuts, upcoming automation. Separate currencies unless an explicit dated FX conversion is shown.
- Invoices: approval, validated immutable issuance, export, sending, payment tracking, credit/void history. [What an invoice is today](invoice-workflows.md#what-an-invoice-is-today) says how much of this is built.
- Templates: versioned category definitions, reusable fields/layout components, original or licensed assets, visual previews.
- Automation: workflow versions, scheduling, execution history, channel health, and collection exceptions.
- Clients: contacts, statements, invoices, payments, timelines and collection analytics by day/week/month/quarter/year.
- Settings and help: searchable grouped settings, contextual help, support tickets, release notes and redacted diagnostics.

## Architecture proposal
React and TypeScript shared frontend, CSS design tokens, responsive PWA plus Capacitor native adapters; evaluate platform performance and accessibility before final dependency decisions. Python modular API with PostgreSQL, managed authentication, private object storage, durable queues and isolated workers. Separate billing, identity, workspace, customer, template, payment, tax, export, delivery, search, AI and audit domains. Prefer modular monolith over premature microservices; isolate rendering, uploads and external network jobs. Provider-independent AI gateway proposes structured changes; domain services validate and execute. Do not require AI for manual invoicing.

## Modern language and service boundaries
TypeScript and Python are the primary programming languages, as requested by the product owner. SQL remains necessary for database constraints, queries and migrations; native Swift/Kotlin adapters are limited to capabilities that require them.
- TypeScript: strict mode, React UI, shared components, CSS tokens, PWA/Capacitor shell, the unfinished invoice kept on the device, typed client, browser and native bridge integration. No client-side authoritative financial or access decisions.
- Python: proposed FastAPI API, Pydantic validated request/response schemas, authoritative Decimal calculations with explicit rounding, document generation, AI tool orchestration and durable background jobs. Use typed interfaces, static analysis and pytest. Avoid a duplicate Node API or duplicate business rules.
- Contract: versioned OpenAPI schema generated from authoritative Python API models; generate TypeScript client/types and fail CI on contract drift. Use explicit decimal strings or validated minor-unit amounts plus ISO currency codes across boundaries. No binary floating-point money calculation.
- Data: PostgreSQL transactions, constraints, workspace-scoped policies and explicit service authorization. Atomic issuance and payment reconciliation. Private object storage with narrowly scoped signed access.
- Runtime: separate lightweight web frontend, API and resource-limited document/job workers; choose supported stable dependency versions, pin lockfiles and runtime versions, test native compatibility and maintain an SBOM. No unapproved production service or provider creation.
- Test strategy: TypeScript typecheck, lint, component/browser tests and Playwright; Python lint/typecheck, pytest unit/integration and concurrency tests; contract, security, native and visual tests. Use isolated resources and fictional records.

## Data boundaries
Users, sessions, workspaces, memberships, clients, contacts, invoice headers/items/revisions/sequences, tax snapshots, payments/allocations, template versions, private artifacts, delivery events, automation policies/jobs, AI proposals/approvals, audit/consent/retention, help tickets. Every private entity has enforceable workspace association. Financial calculations use exact decimal or validated minor units, explicit currency precision, atomic numbering and idempotency. No destructive overwrite of issued invoices. Offline drafts use controlled local storage; issuance needs server validation unless separately approved lawful offline issuance is implemented.

## Delivery sequencing
Foundation and design system; authentication/workspace isolation; invoice engine/editor; exports/sharing; Home and clients; template system; AI/automation; Settings/Help; security and compliance acceptance; staged distribution. Use separate reviewable implementation PRs and isolated test resources. No production changes, app-store publication or merge implied by this architecture proposal.

## Progress and review record
2026-12-06: approved planning scope and product name; repository access and initial main commit e289cac514b24f4376b9332564f9575743ea239b verified; no open PRs before branch creation. Recovered the prepared architecture specification and updated the language boundary to TypeScript/Python. Public repository: only non-sensitive planning text; logo and design archives remain pending or external. No application code, runtime testing or independent review yet. Review exact-head CI; missing checks are not a pass.
