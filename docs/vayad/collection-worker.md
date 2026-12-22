# AutoPilot collection worker

The collection worker processes approved, due jobs already in PostgreSQL. It uses the rule evaluator from the simulator and reads payment facts from the workspace ledger. Record, owner-attention and review branches write to the client timeline. A stop branch also stops the workflow. Owner attention is recorded in-app. The worker skips outbound reminder and acknowledgment branches and records the reason on the job and timeline. An expired dispatch with a potentially external outcome moves to unknown for owner review and preserves any existing provider acceptance evidence.

The worker uses the existing queue and five-minute lease. Each transaction claims and settles one job together with its activity record. An interrupted transaction rolls back all three changes. A job can settle only in the transaction that claimed it. A queue-wide transaction lock serializes execution in the existing queue order when scheduler invocations overlap. Each invocation handles up to 20 jobs.

The worker checks the workspace, invoice, assignment, active rule version, current approver role and rule digest before applying an internal action. It compares the occurrence to the schedule generated from the current invoice dates and skips a job claimed after its missed-run grace period. The grace check uses the schedule's minute precision, so zero grace permits only the scheduled minute. Extension requests and recipient suppression lack durable state. When a branch depends on one of those facts and the stored evidence cannot resolve it, the worker records that owner review is required.

## Staging rehearsal

Start from the reviewed migration history, take a backup and rehearse the restore in an isolated database. Apply `202612070012_collection_worker.sql` in order, followed by the [migration 020](../../supabase/migrations/202612090020_collection_worker_heartbeat.sql). The migration adds role and function grants and narrows legacy worker access to business-scoped clients.

Provision a dedicated login able to `SET ROLE vayad_collection_runner` as its only application role, without superuser, database creation, role creation, replication or RLS bypass privileges. Set the server-side `VAYAD_COLLECTION_DATABASE_URL` to its PostgreSQL URI with one hostname and an explicit database. The worker verifies the session login, forces TLS certificate and hostname verification, and assumes the runner role for each queue and heartbeat transaction. Run a single scheduler for this collection queue, using the approved isolated worker host. The recurring draft scheduler uses its existing separate queue and role.

```sh
python -m services.api.collection_worker
```

Use fictional queued jobs to confirm that an internal activity appears once after two invocations, outbound work is skipped, an expired dispatch goes to review, and the login cannot read application tables. The process reports counts by final job state. The operator can read `last_completed_at` and `jobs_completed` from `vayad_private.collection_worker_state`. A successful idle poll records zero jobs. Alert when the heartbeat is absent beyond the accepted schedule interval and runtime allowance. To stop the worker, suspend its scheduler and revoke the dedicated role grant. Keep the recorded history and any unresolved dispatch evidence.

### Health and recovery

On an approved persistent host, schedule one invocation per minute with the
existing command `python -m services.api.collection_worker`. Run a single
instance with a supervisor that prevents overlapping runs and captures nonzero
exit codes. Use a separate monitor login that can assume only
`vayad_collection_monitor`. Set its private `VAYAD_COLLECTION_MONITOR_DATABASE_URL`
and schedule `python -m services.api.collection_worker --health-check` independently.
Route monitor failures to operations. An idle successful poll is healthy.
An absent heartbeat, a heartbeat older than five minutes, a database failure
or an invalid result makes the health check fail. The monitor cannot claim jobs,
change the heartbeat or read invoice data. Preview group discovery and the
standalone collection worker use their separate configuration and approval.

To rehearse restart, allow a fictional claimant's lease to expire and start a new
invocation. Verify a dispatch with an unknown outcome enters review. Keep live
provider gates off and check that the next idle invocation restores health.
Production needs an approved host and a verified alert destination.

## Release dependencies

The proposed `control_collection_assignment` RPC takes five arguments.
`p_workspace` and `p_assignment` are scoped IDs, `p_command` is a UUID reused
only for the same request, `p_action` is `pause`, `resume` or `stop`, and
`p_expected_status` is `active` or `paused`. It returns the committed status
for that command. The client can call it with the active Supabase session after
schema acceptance. Refresh on SQLSTATE `23514` and show owner review when
resumption is blocked. SQLSTATE `42501` rejects an unauthorized or revoked
session. Stop cancels undispatched jobs and preserves delivery evidence.

The private enrollment adapter uses the approved Python rule and schedule.
It records the approval, then enrolls an issued invoice and its initial jobs
with a verified manager, server-owned rule version and connection. Reuse the
UUID for retries of the same assignment. Rehearse the proposal with
`vayad_collection_enroller` and keep the workspace's `collection_enabled`
off until separate approval. This switch gates new enrollment. To stop existing
work, pause the workspace or stop the assignment and suspend its scheduler.

The worker needs an approved host and a durable enrollment and queue-writing path before it can operate on customer workflows. Verified payment ingestion and follow-up cancellation, recipient and consent policy, provider credentials and idempotency, and reconciliation for unknown delivery outcomes require separate end-to-end verification and release approval. The current implementation keeps external delivery disabled.

For Gmail and Outlook authorization, provision the narrow `vayad_mail_oauth`
role only after the proposal is reviewed. The `mail_oauth.py` adapter binds
each pending operation to one verified workspace manager session, client,
provider and allowlisted HTTPS callback. Store the dedicated state key in the
approved server secret store. Commit state before returning the authorization
URL, and commit consumption before exchanging the provider's code. The tables
hold state digests and expiry only. Authorize the provider app, reviewed token
storage and connection callbacks separately before offering live connection.


### Checked provider HTTPS transport

Use `services.api.provider_http.ProviderHttpTransport` with the existing
mail token and delivery adapters and the Maya sandbox inquiry adapter.
It accepts only the configured-in-source Gmail and Outlook token/send
URLs and the fixed Maya sandbox payment inquiry path with a UUID. It
verifies the TLS certificate and host, bounds request and response
sizes, rejects incomplete response frames, uses a five-second socket inactivity
timeout, closes the connection, and never follows redirects or returns provider error bodies. Mail treats an unreadable acknowledgment as
ambiguous. A recognized HTTP 429 can preserve a bounded numeric retry hint.

Use the checked transport for isolated operator rehearsals. Mail and payment
activation require separate provider and workspace acceptance.

### Private mail credentials

Apply [the mail credential proposal](../../supabase/proposals/mail-credential-vault.sql)
after the OAuth state proposal in a disposable rehearsal. Two dedicated logins
assume the existing `vayad_mail_oauth` installer role and the proposed
`vayad_mail_delivery` reader and refresh role respectively. Each connection
must be checked out exclusively in idle autocommit mode. Installation requires
a current workspace manager and a server-approved connection. Verify the
mailbox with the provider before installing anything.

The database stores bounded authenticated ciphertext and an expiration.
Provision versioned random 32-byte AES-GCM keys in the approved secret
store, separately from the database and backups. Bind each envelope to its
workspace, connection, provider and confirmed sender. Keep the old key
available until every connection has refreshed under the new key or been
reconnected, and handle retention of encryption keys for approved restores.
Keep request bodies, keys, references, and provider responses out of logs.

A refresh may claim a credential within five minutes of expiry. The shared
database commits the claim before the provider request. A matching response
can replace the envelope once. A provider error, process crash, or uncertain
persistence leaves the connection held for review. Never replay the grant.
Local revocation removes the active envelope. Recovery requires an
authenticated disconnect and fresh provider authorization on a new
server-approved connection. Reconcile provider-side grants separately.
An operation already sent to the provider may still complete during disconnect.

The sandbox tests use fictional credentials. Provider mailbox identity,
remote grant revocation, the connection/reconnect endpoints, approved worker
credentials, and managed sandbox delivery and reconciliation remain release
dependencies. Keep customer email disabled.


### Sandbox payment portal contract

The default-off sandbox portal creates durable links for eligible issued,
unpaid invoices in a verified manager's workspace. The existing ledger
provides the outstanding balance after verified allocations. The correction
policy blocks share links for corrected invoices pending their separate
review and distribution workflow.
No link can activate provider checkout or mutate payment state.

| Operation | Contract |
| --- | --- |
| `POST /api/v1/payment-portal/invoices/{invoice_id}/link` | Verified owner/admin bearer and workspace header. Send `{"request_id":"<UUID>"}`. Return `url`, `expires_at`, and `qr_modules`. Reuse the same UUID for an exact retry. An eligible invoice with a retired ID or changed key returns 409. An ineligible invoice returns 404. |
| `DELETE /api/v1/payment-portal/invoices/{invoice_id}/link/{request_id}` | Verified owner/admin bearer and workspace header. A 204 is safe to replay. |
| `POST /api/v1/payment-portal/lookup` | Send a JSON body with `token`. No account is required to read the bearer link. Return business name, invoice number, currency, due date, exact outstanding minor-unit string and expiry. An unknown, expired, revoked, fully settled, corrected, disputed or disabled link returns 404. A throttled lookup returns 429 with a bounded `Retry-After` header. |

Web/Capacitor must open a clean `/pay#<token>` browser route and read the
fragment without sending it as a path or query parameter. Format amounts
with the server currency. Never cache the token, include it in a breadcrumb,
pass it to analytics, or use the QR as payment confirmation. Treat the
URL as a bearer document capability and share it only with the intended
recipient. Use a QR quiet zone around the server matrix. Pending and
confirmed payment statuses remain ledger-controlled and require a separate
checkout/reconciliation contract.

Use the generated `LinkRequest`, `Link`, `Lookup` and `PortalInvoice`
schemas. Display actions only with `payment_portal_sandbox` and an
authorized workspace. `payments_live` remains false. Verify altered,
expired and revoked links, wrong-workspace writes, anonymous lookup,
regenerating after revocation, and refusal in production mode.


Portal lookup limits are atomic across API instances. Each minute admits at
most 30 requests per recognized link and 600 for all unknown, expired or
revoked tokens together. Recognized links never use the shared budget, so
made-up tokens cannot block them. Unrecognized tokens create no per-link rows. On 429, preserve
the last known view only for the same token, stop automatic retries, and
offer retry after the indicated delay. These database limits complement
staging access protection and the approved edge abuse configuration.
