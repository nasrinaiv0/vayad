# Vayad production runbook

The web app serves personal accounts and their [invoices](invoice-workflows.md#what-an-invoice-is-today). Business workspaces, their issuing of invoices and payment collection are switched off. The health answer still calls that `draft-only`. Use the [historical release record](codex-readiness.md) only for the earlier database baseline. Steps marked ★ require separate owner authorization.

For the current candidate, start with the [publishing checklist](publishing-checklist.md) and [database service access report](release-access.md). Inspect the live catalog before any ★ provisioning. Keep mail delivery, account removal and commercial checkout disabled pending their separate checks.

## 1. Release gates (all must be true)

| Gate | Evidence | Owner |
|---|---|---|
| Exact-head CI green (`verify`, `browser (1)` to `browser (4)`, `draft-isolation` incl. DB isolation + race) | GitHub Actions run for the release SHA | Engineering |
| Known findings resolved. No second reviewer needed | Exact release PR record for each affected domain | Engineering |
| Apple `apple-verify` green on Codemagic | Codemagic build log | ★ Owner starts the run |
| Visual approval of new automation UI and native app | Screenshots in PR | ★ Owner |
| Legal/tax: BIR invoicing, Data Privacy Act, terms, privacy policy, retention | Signed review | ★ Owner + counsel |
| Provider onboarding: Gmail/Outlook app review, PayMongo/Maya merchant + sandbox | Provider dashboards | ★ Owner |
| Production governance | Reviewed release SHA and recorded authorization for any rollout | ★ Owner |

## 2. Database migration (Supabase) ★

1. Take a fresh production backup, record its timestamp and checksum, and rehearse restoring it in an isolated database. A secure local restore can meet this requirement when the owner elects to skip a hosted staging project. Keep the backup and test output with customer data in approved storage.
2. Compare the restored catalog and recorded migration history with the [historical baseline](codex-readiness.md), the tracked migration manifest and the [current migration order](store-lifecycle.md#before-any-change). Reconcile the different platform versions before using Supabase CLI migration automation.
3. Apply the reviewed pending migrations to the isolated restore. Run the isolation and race suites, check privileges, and review the security and performance advisors. If using the current production schema for a draft-only web release, leave features that need pending migrations off and validate the existing authenticated workflows with two approved test accounts.
4. With the release feature gates off, apply the exact reviewed forward SQL during the approved window. Monitor locks, before and after row counts, sequences and policies.
5. For recovery, stop worker schedules, disable affected paths and preserve recorded data. Use a reviewed forward fix or an authorized restore after assessing writes made after the backup. Keep an MFA-capable web build available.

Rehearse `settings-session-assurance.sql` after migrations 011 and 014 and
the tracked complete-draft migration. The proposal checks the active Supabase session
for browser Settings data access and gives profile writes a server timestamp.
With two approved test accounts, check profile editing, business defaults,
personal export, request intake and cancellation, draft history, and recurring
schedules. Repeat after session revocation and with a verified MFA factor.
Require a working sign-in recovery path on the accepted web candidate before
applying these gates. The direct export limit covers the whole 8 MiB response.

Production was verified through repository migration 019 on December 9. The
numbered migrations below are prepared for review. Reconcile Supabase's recorded
versions with the repository and verify the checksums before any approved rollout.

| Migration | SHA-256 |
| --- | --- |
| [020 Collection heartbeat](../../supabase/migrations/202612090020_collection_worker_heartbeat.sql) | `3730ab1d1ffd1880a853c61868f04a727798c01475e60b4c60148ccd95c78639` |
| [021 Design recovery circuit](../../supabase/migrations/202612090021_design_recovery_circuit.sql) | `c0bcf593475f8db7cab08f72ebd5f7830c1e0770c77faa918953308236470100` |
| [022 Advisor hardening](../../supabase/migrations/202612090022_advisor_hardening.sql) | `083a430e78bc5d3dd79b1d78e8790f9e3b09b1344d7652939ec03ed9f373dcf4` |

020 creates a private heartbeat with a read-only monitor interface. 021 promotes
the recovery circuit and preserves quota records and the existing budget. 022
preserves the automatic RLS event trigger and the workspace client's combined
read policy. It adds covering indexes with a three-second lock timeout. Verify
privileges, table access and advisors after rollout. Rehearse on a fresh backup
if an isolated database already contains standalone versions of these proposals.

The six CX13 prerequisites are tracked forward migrations after 023. Apply
these exact numbered files once, in filename order, on an approved isolated
database. This is not permission to change hosted SQL. See the
[immutable migration inventory](../../supabase/operations/cx13-tracked-migrations.json).

| Order | Tracked migration |
| --- | --- |
| 1 | [20261214043844_cx13_draft_market_currencies.sql](../../supabase/migrations/20261214043844_cx13_draft_market_currencies.sql) |
| 2 | [20261214043845_cx13_complete_draft_storage.sql](../../supabase/migrations/20261214043845_cx13_complete_draft_storage.sql) |
| 3 | [20261214043846_cx13_invoice_corrections.sql](../../supabase/migrations/20261214043846_cx13_invoice_corrections.sql) |
| 4 | [20261214043847_cx13_collection_controls.sql](../../supabase/migrations/20261214043847_cx13_collection_controls.sql) |
| 5 | [20261214043848_cx13_collection_enrollment.sql](../../supabase/migrations/20261214043848_cx13_collection_enrollment.sql) |
| 6 | [20261214043850_cx13_group_collection_discovery.sql](../../supabase/migrations/20261214043850_cx13_group_collection_discovery.sql) |

The full disposable CI restore rehearses the remaining proposals separately. Their
order, what each needs, how to check it and how to go back are in
[the list of proposals](../../supabase/proposals/README.md).

The mail credentials proposal SHA-256 is
`f25a1579db8bdd95ddf132f4974b33bd0475cdf1cbf94ef5dd8db85955c7bc1c`.
It attaches only to existing approved connections. Before approving any
rollout, verify idle-autocommit transactions, the OAuth and delivery role
split, race-safe refresh, and revoked session denial against a disposable
restore. To suspend operation, revoke both dedicated logins and keep
delivery disabled. Preserve ciphertext and approved encryption keys with
their separate retention controls. Reconnect any connection held after an
ambiguous provider exchange.

### Group Collection isolated runtime

On the PR #24 stack, rehearse migration 019 and
[group discovery](../../supabase/migrations/20261214043850_cx13_group_collection_discovery.sql) after
the tracked collection-enrollment migration. Use only the fictional provider connection.
Review the [scoped configuration and suspension procedure](group-invoice-collection.md#scheduling-and-operator-checks)
before starting a host scheduler. The worker uses the existing heartbeat. The
workspace overview reports backlog, due jobs, failed and dead-letter jobs,
unknown outcomes, and isolated review holds. Production provider metrics and
hosting require separate acceptance.

## 3. Worker ★

- Rehearse the bounded PostgreSQL worker with fictional jobs and a dedicated `vayad_collection_runner` login on an approved staging host. Use the [collection worker runbook](collection-worker.md).
- The worker records internal collection outcomes, skips outbound actions and holds expired dispatches for owner review. Complete durable enrollment and provider reconciliation before approving customer workflows.
- Keep `issuance`, `email_live` and `payments_live` disabled until their release gates pass.

## 4. Secrets and configuration ★

| Secret | Where | Notes |
|---|---|---|
| `VAYAD_JWKS_JSON`, `VAYAD_JWT_ISSUER`, `VAYAD_JWT_AUDIENCE`, `VAYAD_SUPABASE_PUBLISHABLE_KEY` | API (Vercel env) | Public JWKS and publishable key for the same Supabase project |
| `VAYAD_COLLECTION_DATABASE_URL`, `VAYAD_DESIGN_QUOTA_DATABASE_URL` | Worker or API server | Separate scoped logins and verified TLS |
| `VAYAD_COMPLETE_DRAFTS_ENABLED`, `VAYAD_DRAFT_DATABASE_URL` | API server | Default off. Enable after schema and staged identity checks. The dedicated `vayad_draft_login` assumes only the `vayad_draft_api` role over verified TLS. From Vercel use Supabase's transaction pooler, with the user name `vayad_draft_login.<project reference>`. |
| `VAYAD_MAILBOXES_ENABLED=1`, `VAYAD_MAILBOX_DATABASE_URL` | API server | A person's own mailboxes. Default off. The dedicated `vayad_mailbox_login` assumes only the `vayad_mailbox_api` role over verified TLS. Emails from Vayad's own address need this database login too: every email is claimed and counted there before it is sent. |
| `VAYAD_MAIL_CREDENTIAL_KEYS`, `VAYAD_MAIL_CREDENTIAL_ACTIVE_KEY`, `VAYAD_MAIL_STATE_KEY` | API server | Encrypt mailbox access and sign the OAuth state. Losing a credential key means that everyone connects again. Keep old keys in the list while rotating. |
| `VAYAD_GMAIL_CLIENT_ID`, `VAYAD_GMAIL_CLIENT_SECRET`, `VAYAD_OUTLOOK_CLIENT_ID`, `VAYAD_OUTLOOK_CLIENT_SECRET` | API server | Optional. Without them Gmail and Outlook show “Not available yet”. Redirect: `VAYAD_PUBLIC_ORIGIN` + `/api/v1/mail/oauth/{gmail or outlook}/callback` |
| `VAYAD_FOLLOW_UPS_ENABLED=1`, `VAYAD_FOLLOW_UP_DATABASE_URL` | API server | Automatic follow-ups. Default off. Needs the mailbox variables. The dedicated `vayad_follow_up_login` is `noinherit` and may only set the role `vayad_follow_up_runner`. First add a rate limit for `/api/v1/pay-date/` in Vercel's firewall. The service itself allows an address 60 tries a minute, but each running copy counts alone. |
| `CRON_SECRET` | API server | At least 32 random characters. Vercel sends it with the scheduled run every 15 minutes. Without it no reminder goes out. |
| `VAYAD_GMAIL_READING_ENABLED=1` | API server | Only after Google has approved `gmail.readonly` for this app. Until then follow-ups are not offered for Gmail. |
| `VAYAD_MESSAGES_ENABLED=1`, `VAYAD_MESSAGES_DATABASE_URL` | API server | Automatic reminders through a business's own Telegram, LINE, WhatsApp or SMS account. Default off. The dedicated `vayad_message_login` is `noinherit` and may only set the role `vayad_message_runner`. Needs the mail keys, `VAYAD_PUBLIC_ORIGIN` and `CRON_SECRET`. First add the same firewall rate limit for `/api/v1/reminders/`. |
| `VAYAD_TELEGRAM_ENABLED=1`, `VAYAD_LINE_ENABLED=1`, `VAYAD_WHATSAPP_ENABLED=1`, `VAYAD_SEMAPHORE_ENABLED=1`, `VAYAD_TWILIO_ENABLED=1` | API server | One switch for each way to send. Only the value `1` counts. Add the way's sentences to the policies first, see [message channels](message-channels.md). |
| Webhook signing secrets (2 for rotation) | Worker/API env | ≥ 32 bytes; rotate by adding the new one first |
| OAuth client IDs/secrets | Worker env (secret manager) | Refresh tokens stored as `vault://` references only |
| iOS signing assets | Codemagic signing | The manual `apple-ios-archive` workflow exports a signed IPA |

`VAYAD_DEMO_FIXTURES` must be unset in production (the API also refuses it when `VERCEL_ENV=production`).

### Saved invoices ★

The code calls a saved invoice a complete draft.

After the migration and backup gates, verify that `vayad_draft_login` has no application table access and can assume only `vayad_draft_api`. Avoid granting the API role to browser or provider roles. Every server connection checks the hostname and trusts only Supabase's published authority, `services/api/supabase-ca.crt`, which expires on 26 April 2031. A test fails 180 days before that.

Apply the tracked currency migration before the complete-draft storage
migration. The old partial save remains limited to PHP, USD and EUR. Enable
complete save with expanded currencies only after the client can list,
reopen and display them, including their official precision. A recovery
build must preserve access to any expanded-currency drafts already saved.

Before the proposed snapshot cutover, count enabled schedules with partial sources and confirm that the rollout can pause them. The statement updates those schedule rows while retaining saved drafts and run history. Keep scheduler invocations stopped until the application can explain the pause and help the owner save a new complete source and create a replacement schedule. Verify the paused state, intact export and absence of partial copies during staging.

For staged acceptance, call `POST /api/v1/personal/drafts/{draft_id}` with `DraftContent`, `Authorization: Bearer <access-token>`, and `X-Vayad-Workspace: personal`. Generate a random UUID per new snapshot and reuse it only for retries of the same content. The response includes the server's provisional totals. A changed snapshot needs a new UUID. Verify that `GET` returns an owned complete snapshot, an explicit `legacy` status for an owned partial row, and the same 404 for missing and other accounts' drafts. Verify revocation, required MFA, retry conflicts, recurring copies, and export with two staged accounts. Keep the flag off until the app is ready to consume the contract. To disable the HTTP feature during recovery, set `VAYAD_COMPLETE_DRAFTS_ENABLED=0` without removing stored records.

Keep `VAYAD_DRAFT_PRIVACY_ENABLED=0` through the approved rollout of
`personal-records-privacy.sql`. Test both private routes and the new display in
Settings with two synthetic accounts. Verify stale edit rejection, scheduled
source cancellation, paged export completion and cross-account denial.
Set the flag back to zero to stop new API deletions and paged exports during
recovery. Retain deleted-identifier records with the account to prevent stale
replays. An authorized backup restoration must preserve subsequent deletions
by reconciling deleted identifiers against the restoration snapshot before use.

### Delete an account

[20261225110000_privacy_cases.sql](../../supabase/migrations/20261225110000_privacy_cases.sql)
must be applied first. One request is carried out like this:

1. In the console, open the request and start the review. Compare the account with
   the person who asked. Hold the request, with a reason and a date, if anything is open.
2. Look: `uv run --locked python -m tools.delete_account REQUEST_ID --live`. It changes
   nothing. It lists what goes, what stays and why, and what stops the deletion.
3. Delete: the same command with `--carry-out`, then type the words it shows. It
   withdraws Apple's and Google's access first, and asks Telegram to stop passing on
   what clients write to a connected bot. Everything in the database, with the
   sign-in account, goes in one transaction: all of it, or nothing.
4. If it stops or fails, fix what it names and run it again. A second run after it
   worked changes nothing.
5. In the console, write to the person, say what is left for them to do (the command
   lists it), and choose **Mark as told**. That removes their address. It is removed
   after 90 days in any case.

A business with other members needs another owner before the deletion. A business with
issued invoices and no other member stops it too: `--keep-business-records` keeps that
business without the person. Ask for tax advice before you choose.

The command needs `VAYAD_PRIVACY_DATABASE_URL`, for a login that can assume only
`vayad_privacy_reviewer`, and the server's `VAYAD_APPLE_*` and `VAYAD_MAIL_CREDENTIAL_*`
settings when that access is stored. Keep that login off the web server. Create it once,
with the owner's approval: `create role vayad_privacy_login login noinherit`, set its
password with `\password`, then
`grant vayad_privacy_reviewer to vayad_privacy_login with inherit false, set true`.
Rehearse with a test account before the first real request.

After restoring a backup, run the command again for every deletion completed since that
backup. The request numbers and dates stay for this. Note them before you restore.

Apple disconnection stays off until all of these are in place: the migration
[20261226043000_apple_deletion_grant.sql](../../supabase/migrations/20261226043000_apple_deletion_grant.sql), the draft
connection above, and the server secrets `VAYAD_APPLE_TEAM_ID`,
`VAYAD_APPLE_KEY_ID`, `VAYAD_APPLE_PRIVATE_KEY` (the Sign in with Apple key) and
`VAYAD_APPLE_GRANT_KEY` (32 random bytes, base64url). Losing the grant key makes
stored tokens unreadable, so finish open deletions before replacing it.
People who sign in with Apple in a browser confirm on the deletion page. That also
needs `VAYAD_PUBLIC_ORIGIN` and one more return URL on the Services ID
`com.nasrinai.vayad.web` in the Apple developer account:
`https://vayad.nasrinai.com/api/v1/account/deletion/apple/callback`. Vayad keeps with
each token whether the app or the browser asked for it, because Apple revokes a token
only for the one that asked.

### Personal Home summary ★

Keep `VAYAD_PERSONAL_SUMMARY_ENABLED=0` until the reviewed
[summary SQL](../../supabase/proposals/personal-summary.sql) has passed the
approved restore and deployment gates. Its SHA-256 is
`fe0a9e011634deb11ae127d7935ea050e3339008a7beaee029c2249ac0f6588a`.
The proposal uses the existing draft connection and rechecks the supplied
owner, session and MFA. It returns provisional aggregates only. Verify
two accounts, revoked sessions, legacies, concurrent revisions, and the
window limit with synthetic staged data. Confirm the query's statement
timeout and plan under representative account volumes. Set the flag back
to zero to disable the HTTP feature during recovery.

### Invoice corrections ★

Rehearse the tracked invoice-corrections migration after the complete draft storage and
invoice issuance release SQL. Leave each workspace's `corrections_enabled`
flag off until the financial workflow and its market clearance are approved.
The private issuer call records internal credits against the open amount and
voids with no applied balance. It preserves the issued snapshot, stops future
collection and revokes payment links. The recorded balance is the balance at
the correction event. Verify concurrent allocation, refund and correction
handling and the consumer's display of the correction trail. Qualified review
must specify statutory document sequencing and when and how collection can
resume. To suspend new corrections, disable their workspace approval flag
and retain the journal of committed events and corresponding financial holds.

For workspace balances, call `read_workspace_invoice_balance` with
`p_workspace` and `p_invoice` using the active member session. The RPC
returns zero rows when that invoice is absent in an authorized workspace.
Its single-row result contains `currency`, `lifecycle`, `disputed`,
`issued_minor`, `credits_minor`, `applied_minor`, and `outstanding_minor`.
Keep the minor-unit fields as integer strings and present amounts from the
RPC. Use the immutable original snapshot for the issued invoice.

### Design provider recovery ★

Rehearse migration 021 and keep `VAYAD_DESIGN_GENERATION_ENABLED=0` and
`VAYAD_ARIES_HELP_ENABLED=0` through promotion. Built-in designs remain available
when the provider or revised quota interface is unavailable. Use
`VAYAD_OPENROUTER_MODELS` for the approved ordered model subset. Production
and Preview have this name in Vercel metadata. Review model IDs and provider
retention privately before enabling generation.
Vayad sets no request limit of its own (owner decision, 23 December 2026), so set
a credit limit on the OpenRouter key before enabling paid generation. Confirm zero-retention routing uses the approved
model order. The operator can query aggregate counts of `succeeded`, `failed`,
`timed_out`, and pending receipts in `vayad_private.design_provider_outcomes`,
along with the recovery timestamp in `vayad_private.design_provider_circuit`.
These records retain the past 24 hours on active systems and contain no user or
prompt data. Set budget notifications in the provider's console. Route an
operator alert when the circuit remains open or outcome writes fail. Derive the attempt count
from the admission ledger so legacy reservations are included.

```sql
select (select count(*) from vayad_private.design_generation_attempts
        where reserved_at > statement_timestamp() - interval '24 hours') as attempts_last_24h,
       circuit.opens_until
from vayad_private.design_provider_circuit circuit;
```

To suspend paid AI, turn it off in the owner console or clear its enable flag.
Confirm built-in designs remain available.

### Aries prompt privacy mitigation ★

On 8 December, Vercel's production alias `vayad.nasrinai.com` pointed to
`dpl_Baajg9G2yxJCeArWzzu7rUNwWY9w` at commit
`01410f0a2b33c5d3d168d1b06cf8ffcb4c26c265`. That source allows typed prompt
text to leave for OpenRouter. The replacement candidate permits static help
only and defaults `VAYAD_ARIES_HELP_ENABLED` to zero. Supabase read-only
inspection still showed history through repository migration 009. The
design quota migration and recovery-circuit proposal are therefore pending
on the hosted database.

1. Record approval for the affected `nasrinai-inc/vayad` production project
   and exact reviewed mitigation commit. A merge to `main` deploys to production.
2. Confirm `VAYAD_ARIES_HELP_ENABLED` is absent or zero in the deployment's
   server environment. Capture the current alias and tested rollback identifier
   before the separately approved, protected build/promotion. Choose a
   rollback that has Aries egress disabled. Reverify draft, Settings and
   auth compatibility on any pre-Aries build before using it as rollback.
3. After promotion, verify the alias targets the approved commit,
   `GET /api/v1/health` succeeds, and `GET /api/v1/capabilities` returns
   `ai_assistant: false` with the existing draft-only release gates. Use a
   designated test identity to verify on-device suggestions and that the
   disabled provider endpoint returns 503 without provider usage. Do not
   submit customer data for verification. Preserve sanitized request IDs and
   available provider usage aggregates.
4. To approve optional generic help later, verify the applied quota and
   recovery SQL, the dedicated TLS login, the account and global cap, the
   approved OpenRouter model IDs and zero-retention endpoints, a conservative
   cost ceiling using the highest allowed usage, budget alerts, and the
   reviewed frontend disclosure and opt-out. Verify the approved sandbox
   and record separate activation authorization before setting the flag to one.

### Sandbox invoice portal ★

Apply the reviewed `payment-portal.sql` only to an approved isolated
staging database after the tracked corrections and collection enrollment migrations.
The verified SQL checksum is
`d5cb9891f03f257e8d032523a2ec822b56f42e9d66d8c1548d319bf1ac0e752f`.
Configure `vayad_portal_login` to assume only `vayad_payment_portal_api`
over verified TLS. Set the server-side origin to the approved portal
host and provision a random 32-byte hexadecimal signing key. Keep both
connection and key out of browser variables and logs. The database
stores capability digests only. Retry a create with the original request
ID while the signing key and eligibility are unchanged. Use a fresh
request ID after key rotation or revocation. Rotation leaves previously
issued capabilities valid. For a key compromise, disable the affected
workspace portal first and revoke affected existing links during the
authorized incident response before allowing new issuance.

The portal enforces a PostgreSQL limit for each recognized link and a shared
budget for unknown tokens. Before any external staging acceptance, test both limits and
the configured edge protection against representative traffic. Keep the
portal off until the reviewed UI and edge controls are in place.
Requires an explicit preview or development runtime, an enabled workspace
clearance, and `VAYAD_PAYMENT_PORTAL_ENABLED=1`. It stays off when the
runtime designation is absent or production. Test on fictional invoices,
including correction denial, expiry, revocation and role denial.
Closing the gate or clearing `portal_enabled` stops lookups without
deleting the ledger or restoring a revoked link. Checkout and production
financial actions require their separate release approvals.

## 5. Release sequence ★

1. Resolve superseded branch dependencies without replaying previously deployed SQL. Obtain exact-head green CI and the owner's approval for each candidate before marking it ready and merging.
2. After deployment approval, promote the reviewed candidate and confirm the expected aliases and commit.
3. Use two authorized test accounts to check sign-in, MFA, revoked access, private drafts and clients, sample PDFs and settings.
4. Run `apple-verify` on approved macOS CI. Since 25 December 2026 GitHub Actions builds the store apps: a merge that changes the iPhone app uploads it to TestFlight, and the Android AAB is a download. See [app builds](app-builds.md). App Review and a Google Play release follow separate authorization and approved privacy disclosures.

## 6. Monitoring and incidents

- The FastAPI response log emits `http.response` as JSON. Use the
  server-generated `X-Request-ID` to correlate an individual result and group
  status and latency by registered operation ID. Request paths, route parameter
  values, query strings, headers, and bodies are omitted. Use these fields to
  compute 5xx and latency alerts in the approved Vercel monitoring path.
- Watch: API 5xx rate, worker heartbeat (jobs claimed per minute), dead-letter count, `unknown` delivery outcomes, payment events in `review`.
- Incident: pause all automation with `workspaces.automation_paused = true` (per workspace) or set `email_live` off globally; jobs then skip with a recorded reason and nothing is sent.
- Payment disputes and unknown sends always route to owner review; never auto-refund or auto-resend.

## 7. Backup and recovery evidence ★

Use the PostgreSQL client major version matching Supabase. The database owner
supplies the read-only backup scope and a protected, encrypted destination
that the release operator can access. Use reviewed credential-file or secret
manager injection and verify TLS hostname. Keep dumps and private SQL output
out of GitHub, CI artifacts and the general Cloud workspace. Confirm backup
coverage for Auth, Storage object bytes, extensions, roles/grants, schedules
and any managed configuration before selecting a backup method. A PostgreSQL
dump does not contain external object bytes or provider settings. Keep an
independent restore path for assets used by the live app.

For the isolated restore, use a local PostgreSQL 17 instance that only accepts
a private Unix socket. Use a reviewed role/extension bootstrap matching the
dump, then restore by explicit isolated connection:

```sh
umask 077
sha256sum --check "$VAYAD_PRIVATE_BACKUP_CHECKSUM"
pg_restore --exit-on-error --single-transaction \
  --host "$VAYAD_ISOLATED_SOCKET_DIR" --dbname "$VAYAD_ISOLATED_RESTORE_DB" \
  "$VAYAD_PRIVATE_BACKUP_FILE"
```

Reconcile hosted catalog and migration history against migrations 001–009
before applying the reviewed forward migrations and proposals. Calculate
and record checksums from the exact release tree. Capture counts and sequence
positions without querying customer columns in any shared log. Confirm no
data egress, role privilege, active MFA/session access, stage-safe capability
flags and index/foreign-key coverage. Record actual durability and elapsed
restore time before the owner sets the recovery point and recovery time
objectives. Freeze affected writes for the rollout and define when to
abort on lock, row-count or advisor regressions. A stale backup cannot safely
replace post-backup financial or privacy events. Restore side-by-side,
reconcile post-backup writes and obtain approval before assigning any
production alias or connection to the recovered database.
