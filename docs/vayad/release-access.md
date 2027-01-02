# Service access before release

**31 December 2026 · Codex · Operator guide for PR #73**

Vayad users sign in with Apple, Google or an email code. The database credentials below belong only to server processes. Keep them out of clients, screenshots, tickets, logs and command lines. Keep each environment separate.

## Inspect first

Use PostgreSQL 16 or later. Select a private, verified connection profile with TLS hostname verification. Check the intended provider project and database before running commands. In these examples, replace `approved_profile` with the local profile name. Never substitute a URL containing credentials.

```sh
PGSERVICE=approved_profile psql -X -v ON_ERROR_STOP=1 -f supabase/operations/release-access-check.sql
```

The [report](../../supabase/operations/release-access-check.sql) reads role metadata only. On 31 December the production catalog gave the following results. Run it again before relying on them.

| Service | Login | Required role | Observed | Private setting |
| --- | --- | --- | --- | --- |
| Recurring drafts | `vayad_recurring_login` | `vayad_recurring_runner` | scoped | `VAYAD_RECURRING_DRAFTS_DATABASE_URL` |
| Personal mail | `vayad_mailbox_login` | `vayad_mailbox_api` | missing login | `VAYAD_MAILBOX_DATABASE_URL` |
| Follow-ups | `vayad_follow_up_login` | `vayad_follow_up_runner` | missing login | `VAYAD_FOLLOW_UP_DATABASE_URL` |
| Deletion | `vayad_deletion_login` | `vayad_deletion_runner` | missing role | `VAYAD_DELETION_DATABASE_URL` |
| Store receipts | `vayad_store_login` | `vayad_store_runner` | missing role | `VAYAD_STORE_DATABASE_URL` |

- **missing role** — stop. Verify the hosted recovery point, owner approval and [migration order](store-lifecycle.md#before-any-change). Apply the approved migrations through the release procedure. Never substitute a manually created empty role.
- **check role**, **check login** or **check membership** — stop. Review elevated flags, extra memberships, inheritance and the ability to set the intended role. Check role ownership and direct grants separately. Never use the database administrator as an app login.
- **missing login** — a new scoped login may be appropriate after explicit approval. Check the target again before writing.
- **scoped** — the login and role flags and memberships meet the runtime checks. Audit object ownership, direct grants and provider configuration separately. Confirm the actual connection and service behavior in a controlled environment.

## Check account deletion separately

The [deletion preflight](../../supabase/operations/deletion-preflight.sql) reads catalog metadata only. It does not execute a deletion, inspect an account, list object names or certify a recovery point.

```sh
PGSERVICE=approved_profile psql -X -v ON_ERROR_STOP=1 -f supabase/operations/deletion-preflight.sql
```

On 31 December production returned `blocking_copies = 1`, `report_installed = true` and `scheduler_installed = false`. One schema with the prefix `vayad_backup` prevents erasure for every user. The scheduler function is part of the pending account recovery migration. The migration alone cannot resolve the retained copy.

1. Leave the worker disabled. Obtain a verified, restorable provider backup separate from the live database. Review the retained copy with the responsible operator and check legal holds, retention requirements and recovery dependencies.
2. Get explicit authorization for any retirement of the old copy separately from migration approval. Preserve required records through the approved process. Never rename a schema, exclude it from the guard or edit the catalog to bypass a hold.
3. Re-run the query. Require zero blockers and both routines installed before testing deletion. Verify the restricted login, credentials and scheduler. A healthy poll can remain visible to the application for up to two hours. A later blocker stops new healthy polls. Respond to a 503 immediately and verify the deadline, retry and hold paths before resuming.
4. A clear preflight is only a global prerequisite. The database rechecks each request for active holds, retained records, files and shared business responsibilities. Verify the actual outcome without recording personal information.

## Create one approved login

Rehearse with `bash tools/verify_worker_roles.sh` on Linux using an isolated local PostgreSQL installation. This creates a disposable socket-only cluster. The CI fixtures and generated credentials must stay in test environments.

For a **missing login** with its required role already present, use the [operator script](../../supabase/operations/provision-release-login.psql) once per approved service. The example selects personal mail. Other accepted values are `follow-ups`, `deletion` and `store`. Recurring drafts have an existing, separate setup.

```sh
PGSERVICE=approved_profile psql -X -v service=mailbox -f supabase/operations/provision-release-login.psql
```

Use an authorized database operator with permission to create the role and grant the designated membership. Generate a distinct high-entropy secret in the approved vault and enter it twice at the hidden prompt. The transaction creates the login with no inheritance, grants only the intended role with SET, and enables login after the credential step. It refuses a missing, elevated or nested runtime role, an unknown service, or an existing login. On error, recheck the report. Never replace another role or rotate a working credential with this script.

## Configure and verify one service at a time

1. Add only the approved private settings from [the server template](../../.env.example). Use a PostgreSQL URI with the correct host, database and dedicated username. If using the supported pooler, append the project reference to the login as required by Supabase. Percent-encode credential components. The application verifies the server certificate. Keep every live switch off while testing prerequisites.
2. Re-run the report and confirm the expected service is scoped. Test its real connection under the approved procedure. Check its own action and a denied unrelated action on synthetic data. Never run a production worker just to inspect connectivity.
3. For personal mail, configure the registered HTTPS origin, provider callbacks and distinct state and encryption keys. Keep every credential version required by existing mailboxes during rotation. A malformed or duplicate version disables the configuration. Workspace mail, direct invoice mail and personal mail use separate paths. Verify mail authorization, opt-out, retries and duplicate suppression before real delivery. Enable Gmail reading only after scope approval.
4. For [account removal](account-recovery-handoff.md), verify Apple revocation keys, 30-day recovery, held records, retries, alerts and the scheduler. Preserve keys needed for outstanding grants. For [store processing](store-lifecycle.md), verify signed test purchases, restoration and provider notifications. Apple and Google handle cancellations and refunds. Each activation and each live transaction requires its own release decision.
5. Record the tested revision, environment, UTC time, service and outcome without identities or secrets. On a failure, stop new work using the approved feature switch, reconcile outstanding leases and provider events, and retain recovery data. Arrange a scoped credential disable or rotation with the operator if needed. Confirm the previous safe behavior before restarting.
