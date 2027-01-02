# Group invoice collection

## Implementation baseline

Codex backend work starts from `3675123652dadb5b34629d6a3d227ca5670bdd26`. PR #11 head
`ec5c480b77b5a856886ee5afc7f04d0c30d4523b` is an ancestor of main via PR #20. The
existing conditional evaluator, invoice assignments, worker queue and activity ledger
are the extension points. PR #22 records the earlier frontend work. PR #23 is a
superseded integration reference. PR #21 records the owner's Git workflow preference.

Codex maintains the dock across web and native clients.
The supplied flowchart is the layout reference. Place Automation between Templates
and Clients and add client-profile checkpoints at days 7 and 30 on the unpaid branch.
Use real components and approved contracts. The image stays out of the public repository.

### Owner reference diagrams — 2026-12-09

The architecture image shows one FastAPI boundary for React, SwiftUI and
Capacitor. FastAPI verifies identity, workspace authorization, request shape
and applicable limits. The existing domain modules own invoice, client,
payment and automation behavior. Supabase PostgreSQL holds approved versions,
the ledger, row policies and the queue. The existing durable workers own
scheduling, retry and recovery after the app closes. Provider adapters own
external I/O. Monitoring, audit logs, backups and security cover the shared
runtime.

The workflow image establishes the sequence **invoice folders → invoices due in
three days → client selection → authorized channel → recorded result**. The
decision then separates verified settlement, recorded replies and no response.
A verified paid balance completes payment collection. A reply is recorded as
a response and enters the approved hold or review path while any balance
remains. A payment link redirect, QR scan or message does not establish
settlement. The unpaid branch checks the due-date, day-7 and day-30 actions.
The day-7 and day-30 profile nodes use distinct server checkpoints. Owner SMS
requires a verified destination and a separately confirmed three-attempt policy.

Use the supplied materials as the Studio reference for rounded rectangular
nodes, simple icons and connectors, and readable IF/ELSE branches at all widths.
Keep the artwork in the owner's shared location. Each node opens a centered
[contextual input or details dialog](claude-execution-handoff.md#automation-node-editor-dialogs--owner-decision-2026-12-09).
Capture new runtime evidence
from the current build.

The first backend slice adds a built-in group invoice policy and extends the
existing approved step and worker contracts so the 7- and 30-day checkpoints commit
to the authoritative client timeline. The reference dates are measured from the
invoice due date in the approved rule's IANA zone. A recorded reply or verified full
payment suppresses the check. Partial verified payment reduces the recorded balance.
The event describes the absence of a recorded reply and does not certify delivery.
Existing approved rules and the historical example remain compatible.

Validate with fake-clock policy and payment tests, a disposable PostgreSQL fresh
install and upgrade, and rollback/replay and tenant-boundary assertions. No hosted
SQL, provider calls, production release, signing, or paid builds are in scope.

## Scope discovery slice

Use membership tables for custom invoice folders and client groups. The authenticated
group dry-run combines selected folders with selected clients or groups, resolves
only issued and eligible invoices for the selected local date plus three days, and
paginates by invoice ID. Multiple matching memberships contribute one result. An
owner or admin must choose an explicit scope or opt in to all folders and clients.
No file duplication, payment mutation, enrollment or external message is performed
by this dry run. This gives the frontend an authoritative selection API while
the durable group activation path remains separate.

Test with duplicate memberships, multiple clients, another tenant, ineligible
invoices and invalid cursors. Validate matching and query cost on isolated SQL.

## Versioned contract and frontend handoff

- `GET /api/v1/automation/group-collection/template` returns an editable rule with
  four scheduled occurrences at offsets −3, 0, 7 and 30. Start the studio from
  this rule for a new group. Existing custom policies and the historical example
  continue to use their original definitions and digests.
- `POST /api/v1/automation/group-collection/preview` requires a verified business
  owner or admin. Send the requested workspace through `X-Vayad-Workspace` and
  the Supabase session as a bearer token. Use the same `as_of`, scope, and
  `next_after` across pages. Preview results are invoice candidates. Provider
  health, consent, suppression and final recipient authorization belong at
  enrollment and dispatch.
- `GET /api/v1/automation/clients/{client_id}/collection-profile` requires a
  verified business workspace session. Follow `next_before` as a string.
  Display the invoice number, due date, observed date, checkpoint day,
  currency and balance. Use the original and outstanding amounts separately.
  Label unavailable delivery evidence separately from the observed absence
  of a recorded reply.
- The Supabase Data API exposes workspace-filtered `invoice_folders`,
  `invoice_folder_memberships`, `collection_client_groups` and
  `collection_client_group_memberships` under the user's own token. Managers
  can create or rename folder and group records and add or remove memberships.
  Folder and group IDs are generated by the database. Use the returned IDs
  and workspace IDs for association. All four relations require active session
  evidence, and writes require the owner or admin role.
- Codex owns the React, SwiftUI and Android presentation. The supplied diagram is the visual acceptance reference for
  Group Automation. Place its tab between Templates and Clients. Connect
  the two profile nodes to the day-7 and day-30 entries. Check the current work record for browser evidence and outstanding native checks.

## Security, performance and runtime

The API forwards the verified user's bearer token to the configured Supabase
host over TLS. It uses an allowlisted RPC name, server-derived workspace ID,
bounded request and response sizes, and no service-role key. Both SQL RPCs
recheck current session and workspace membership. Composite foreign keys reject
cross-workspace associations. Checkpoints are private worker writes tied to the
ready job's lease and transaction ID. The checkpoint and settlement roll back
together, and the unique index makes a repeated write idempotent. Observed
checkpoints never modify invoices or financial allocations.

The preview starts from a partial index on issued, undisputed invoices keyed by
workspace, due date and invoice ID. Memberships use indexed existence queries
and the API returns up to 50 items per request. The history endpoint uses a
partial workspace/client cursor index. The worker retains its existing bounded
20-job batch and serialized queue claim. Throughput under production invoice
volume and lock contention still needs measurement. Initial index builds can
block writes, so rehearse against representative size before scheduling a
hosted migration.

Use the existing `VAYAD_COLLECTION_DATABASE_URL` dedicated worker login and
heartbeat setup. For API reads use the existing server settings
`VAYAD_JWT_ISSUER`, `VAYAD_JWKS_JSON`, `VAYAD_JWT_AUDIENCE` and
`VAYAD_SUPABASE_PUBLISHABLE_KEY`. No new secret or provider credentials are
required by this slice. See [collection worker operations](collection-worker.md).
The local tests used the repository's migration history and fictional data.
A hosted Supabase advisor run requires the designated project and rollout
approval.

For a future approved staging rollout, take and restore-test a backup,
apply 017 and 018 to the reviewed schema, verify RPC grants and tenant
isolation, upgrade the worker, then enroll a fictional checkpoint-bearing
policy and confirm the worker heartbeat and timeline. Keep the scheduler,
external sends and production enrollment gated. If the worker must roll
back, pause checkpoint-bearing assignments and suspend their scheduler
before reverting Python. Earlier workers reject the new rule field. Keep
already recorded events and use a reviewed forward fix. The append-only
timeline serves as the recovery record.

## Remaining acceptance

Group configuration version lifecycle, automatic scanning and durable group
enrollment, overdue backlog policy, reply intake and AI classification,
multi-channel dispatch, live payment reconciliation and verified owner SMS
escalation with grace periods remain open. The current PostgreSQL worker runs
internal steps and records blocked outbound actions. The January sandbox uses
synthetic provider acceptance and signed payment events. It provides no live
delivery or settlement evidence. The production worker host, provider and
merchant onboarding, session and integration verification, retention policy,
release review and any production action require their existing approvals.

## Stacked candidate

PR #24 builds on draft PR #22 at `d41fa1000cfc5387ddbcde9fb5f8f64631fd3fa7`.
The integration retains Group Collection and the personal summary router and
regenerates OpenAPI and frontend types from the combined API. Use the [frontend requirements](claude-execution-handoff.md)
for the UI. PR #24 remains a separate review of Group Collection. After an
authorized source merge of PR #22, verify both new heads against `main` and
retarget PR #24 to it before the Group Collection release decision.

The refreshed combined checkout passed 262 Python tests, strict Python and
TypeScript checks, and contract regeneration. The previous combined checkout
passed 230 Python tests and PostgreSQL 17.12 Group
Collection SQL tests on a fresh install and a restored synthetic 009 database
upgraded through 018. Migrations 017–018 retain their checksums and still
require hosted approval. No production credential or provider was used.

## Verification before stacking

- Local Python suite: 201 passed. The repository unittest suite added 11 passes.
  Ruff, strict mypy, generated OpenAPI and TypeScript types, and the Vite build
  passed. npm and pip dependency audits reported zero known vulnerabilities.
- Disposable PostgreSQL 16.16 passed the fresh and seeded upgrade paths, with
  the existing tenant and worker tests and the new checkpoint and scope tests.
  The SQL tests exercised pay/no-pay/reply distinctions, rollback, replays,
  cursor paging, wrong workspace access and duplicate folder membership.
- Separate Codex review checked tenant boundaries, approval digest stability,
  lease fencing, client reply provenance and API authorization. Follow-up
  changes aligned reply facts, added sandbox checkpoint coverage, and limited
  metadata ID generation to the database. Independent UX review is pending.
- Source review used the current [Supabase RLS guidance](https://supabase.com/docs/guides/database/postgres/row-level-security)
  and [Data API guidance](https://supabase.com/docs/guides/api/securing-your-api).
  Migration checksums appear below.

```text
d6ca8fc01ae403f8b12cc512078e4a20d027a8481a1384b34dcd54fb3db8b3b5  202612070017_collection_profile_checkpoints.sql
11badd3b3785effcad0f89c74be00812458c0f69f22bc1597c1222c427137388  202612070018_collection_scope.sql
```

## Durable workflow and isolated discovery — 2026-12-09

This slice extends PR #24 from 90b6b2d. PR #22 records the owner-approved primary
navigation order **Home → Invoices → Templates → Automation → Clients** for web and native clients. PR #23 remains a
reference for compatible draft conflict cases.

### Backend contract

Use the same verified business session and workspace header as preview.
The routes below share the prefix /api/v1/automation/group-collection/workflows.

| Route | Response and behavior |
| --- | --- |
| GET the collection | GroupWorkflowPage. Request after and limit from 1 to 50. Use next_after verbatim. |
| GET /overview | GroupOverview. Counts come from workflow, ledger and queue records in the current workspace. Upcoming, due, running, failed, dead-letter, review and unknown jobs remain separate. Discovery holds have their own count. |
| GET /{workflow_id} | GroupWorkflow includes the latest saved configuration, its revision and the separately active revision. |
| GET /{workflow_id}/approval | GroupApproval. Managers with current access can read the approved rule, time, sender and scope separately from any newer saved draft. A missing approval returns 404. |
| PUT /{workflow_id} | Send DraftWorkflow with expected_revision, the existing RuleDefinition, selected scope and an optional workspace connection. Use revision 0 and a new UUID to create or duplicate. Use the latest saved revision to rename or edit. |
| POST /{workflow_id}/control | Send GroupCommand with command_id (UUID), expected_revision, expected_status, expected_active_revision and action (activate, pause, resume or stop). Return GroupState. Reuse a command UUID only for an exact retry. |

The displayed approval controls new collections. Resume also releases eligible
assignments previously paused by this workflow, including those from older
approvals. Each keeps its existing recipient and approved rule. Corrections,
unknown outcomes and items requiring review stay on hold. If the version
changes while reviewing, check the latest workflow and confirm separately.
Checking a version never sends a command or silently discards edits.

Send the approved revision exactly as read, including explicit JSON null for
a draft. The saved revision alone cannot identify the currently running rule.
Deploy this contract and the updated controls together before granting access.
Clients that omit the field receive 422, including on pause and stop. Refresh
the client and review the current state before retrying. A stale approval
returns 409. Keep a pending command ID only when retrying the same request.
Every new revision needs a nonblank workflow name and step names. Historical
approvals remain readable with fallback labels.

An edit creates an immutable revision. Activating a new revision affects future
enrollment. Earlier assignments retain their approved scope and rule. Group pause
holds active assignments. Resume leaves corrected or ambiguous ones held, and any with an open dispute, pending
payment or pending proof. Resume those one at a time after the review. To hold one
invoice for longer than its group, pause that assignment while the group is paused. Stop
cancels undispatched jobs and preserves activity. Handle 401, 403, 404, 409, 422 and
503 distinctly. After 409, reload the record and preserve unsaved edits. If the
earlier shared rule approval has lost its manager, prepare a new rule revision and
obtain approval from a current manager. Use a rule-local date for preview as_of
when the workspace and rule use different time zones.

The group_collection_sandbox_configured capability represents isolated configuration
availability. It remains closed in production. Activation requires an unexpired
workspace clearance and a fictional connection. Keep UI language precise about
approval, scheduling, delivery and settled balances.

### Scheduling and operator checks

Apply 019 after 017 and 018 on a disposable or separately authorized database.
Apply the existing complete-draft session helper, invoice corrections, and collection
enrollment migrations before the tracked group discovery migration. That migration shares the
same assignment and queue writer with manual enrollment. It adds a mandatory check at
the existing database claim boundary, including for older collection worker binaries.

Configure a dedicated vayad_group_collection_login with only vayad_group_collection_api.
Use the existing vayad_collection_runner for the scanner. Set VERCEL_ENV to development
or preview and set the isolated group flags from .env.example. Run the existing
services.api.collection_worker entry point from the approved host-side scheduler.
The worker rechecks the approver's manager role, clearance, scope, balance, consent,
and fictional connection. Its approval remains valid when the browser closes.

A worker invocation scans up to 20 invoices that reach the plan's first step today in
the rule's IANA time zone, for example 14 days before the due date. The existing Python
scheduler computes every occurrence of the plan, from 2 to 12 steps, and handles
DST. PostgreSQL verifies supported zone names. Review older invoices manually until a backlog policy is approved. Invalid schedules record one review exception
per invoice and revision. A later run starts from the database and continues beyond
already-enrolled or held rows. Enrollment and job creation commit together. The
database fences concurrent claims and locks qualifying scope memberships through
each transaction. A moved folder or corrected invoice routes a due job for review
before delivery or checkpoint.

The existing collection heartbeat and workspace overview provide durable health
and queue evidence. Alert configuration, delay targets, provider telemetry, and
production hosting require separate acceptance. To suspend the isolated runner,
stop its scheduler and revoke clearance. Pause or stop the workflow to preserve
that state across runner restarts. Rehearse backup and restore before hosted
changes. Preserve approvals, jobs and timeline records during recovery.

### Requirement status

| Area | Status |
| --- | --- |
| Typed template, folder/client scopes, manager preview, and client profile checkpoints | Verified. Uses existing relations and cursor contracts. |
| Versioned drafts, explicit approval, bounded discovery, duplicate protection, and controls | Implemented for the isolated database and worker. |
| Five destinations, Studio integration, native UI, and responsive visual acceptance | Web and Android share the Studio UI. Independent review, native Apple parity and device verification remain open. |
| Outbound delivery, inbound replies, and payment reconciliation | Partial. The simulator, mail vault and payment adapters are available. Verified PayMongo and Maya evidence can settle registered fictional checkouts on the durable ledger. Provider dispatch, reply intake, live payment acceptance, refunds and disputes remain open. |
| Owner SMS escalation | Missing durable dispatch and verified-phone acceptance. Proposed policy counts the due-date, day-7 and day-30 qualifying attempts and excludes the initial courtesy send. Transport retries count once. Live use requires owner confirmation. |
| Hosted staging and production | Blocked on approved migration, provider and hosted identity acceptance, monitoring, independent review and release approval. |

Migration 019 and the dependent proposal SHA-256:

    d226945069be41d798ccff128d7fae69a79efbae1276a72367d1b1e596d1d02c  202612090019_group_collection_workflows.sql
    92dc5305f6e5cef6932f398c58d932eb7f70f3d81491d45a8298fe74c43175fb  20261214043850_cx13_group_collection_discovery.sql

### Isolated settlement

The settlement proposal adds a private merchant binding and a trusted,
invoice-bound checkout registration to the existing payment ledger path. An
operator registers a checkout while its original portal capability is eligible.
Only the dedicated reconciler can apply verified PayMongo notifications or a
Maya authenticated inquiry. The registered provider, reference, link, currency
and exact amount must match. The recorded merchant cannot be rebound, and
provider-authenticated event time must agree with checkout admission. The ledger accepts a late receipt for an already
registered checkout without restoring portal access.

An exact replay is idempotent within the merchant. Changed evidence for the
same event is recorded once for review. A checkout can settle one charge.
A second reported payment ID requires review before it can affect the balance,
credit, receipt history or reminders. A separate registered checkout can still
pay the remaining balance. The signed adapters reject ambiguous JSON before
applying an event. Partial payment lowers the outstanding amount. Verified full
settlement completes collection, cancels undispatched reminders, retains any
in-flight dispatch and history, and revokes the portal in the same transaction.
Excess is preserved as unallocated credit for review. The checkout registry,
merchant binding and approval gates are read-only to the reconciler. Only the
settlement function records the charge key alongside its allocation. The existing legacy
worker cannot write group ledger allocations.

The isolated adapters have no public ingress or provider onboarding enabled.
Durable production verification of capture versus settlement, refunds, disputes
and late provider recovery needs separate acceptance. Keep visible payment
status sourced from the ledger.

Settlement proposal SHA-256 44a6d7032956b91620b49bc0763ad449dae9dd3c0255b70920030e525966ed0a.
