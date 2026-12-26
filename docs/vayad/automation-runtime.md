# AutoPilot runtime

> **26 December 2026.** People see "Recurring invoices". The names below are the code's and stay. A repeated invoice gets the
> next number by itself, and nothing sends it. See [what an invoice is today](invoice-workflows.md#what-an-invoice-is-today).

Codex is implementing the server and configuration work in the Settings draft PR from `9bce7d6ee41283234db0e8a377953dd833d87fa8`. The current workspace rules use the Python preview and simulation engine from PR #11. The private draft schedules use the recurring PostgreSQL runner from PR #15. These are separate execution paths with different inputs and release requirements.

## Implementation and acceptance

- Reuse the recurring draft transaction behind an authenticated scheduler endpoint. A dedicated database login can run current due occurrences through one function. It cannot read draft records, supply a caller-selected execution time, or run the collection job queue. Verify privileges with fictional users, validate the request boundary with mocked configuration and a disposable database, and exercise duplicate triggers and stale credentials.
- Correct reminder rule version identity so two workspaces can approve the same policy independently. Verify immutable approval data and that both tenants can assign the version while cross-tenant assignments fail. Continue using the existing typed rule engine and preview contract.
- Add configuration slots to Vayad's Vercel Preview environment scoped to the PR branch. Leave the values empty for staging credentials. Do not change production environment values, enable cron or apply a hosted migration in this change.
- Keep automatic sends and invoice issuance behind the existing release gates. The collection queue, approved issuance, live provider onboarding and the worker host for outbound messages remain separate release dependencies.

## Vercel Preview configuration

The earlier `codex/workspace-settings` Preview has branch-scoped credential slots. For an approved rehearsal, scope all three settings to the exact candidate Preview. Each deployment receives its environment at build time. The route requires explicit enablement and both credentials.

| Key | Staging value |
| --- | --- |
| `VAYAD_RECURRING_DRAFTS_ENABLED` | Set to `1` for the approved manual Preview rehearsal only. |
| `CRON_SECRET` | A dedicated random bearer secret using 32–128 letters, digits, underscores or hyphens. |
| `VAYAD_RECURRING_DRAFTS_DATABASE_URL` | An isolated staging PostgreSQL URI with one hostname, an explicit database and a dedicated login able to `SET ROLE vayad_recurring_runner`. Use a session pooler when a direct database connection is unavailable. |

After staging has been approved, reconcile the migration history and apply `202612070008_recurring_draft_runner_access.sql` after the recurring draft migration. The database administrator provisions a staging login with `vayad_recurring_runner` as its only application role and without superuser, database creation, role creation, replication or RLS bypass privileges. The adapter checks the authenticated PostgreSQL session login and assumes the runner role for the transaction. Use an explicit PostgreSQL URI. Accepted URI parameters are host, port, user, password, database name (`dbname`) and `sslmode`. The adapter forces certificate and hostname verification and bounds connection, statement and lock time. [Supabase connection options](https://supabase.com/docs/guides/database/connecting-to-postgres)

Exercise `GET /api/v1/automation/internal/recurring-drafts` on the authorized Preview with the bearer secret supplied from a secret store. A successful response contains only a count of drafts created. Verify a due fictional draft, a second call returning zero, an updated heartbeat, and denial without the secret. For a protected Preview, supply both scheduler authentication and Vercel deployment protection through the approved operator tooling. [Vercel cron authentication](https://vercel.com/docs/cron-jobs/manage-cron-jobs)

Activate only one scheduling path for an environment. The existing Supabase Cron option runs inside PostgreSQL. The Vercel endpoint can be called by an approved scheduler where database scheduling is unsuitable. The Vercel config declares `0 17 * * *` (17:00 UTC, 01:00 Philippine time) for the recurring endpoint. This meets Vercel Hobby's daily limit and may run at any point in the scheduled hour. It uses the deployment's production `CRON_SECRET` bearer header. Keep `VAYAD_RECURRING_DRAFTS_ENABLED=0` until separate activation approval, then choose exactly one scheduler. Preview rehearsals use authenticated manual calls. If an invocation reaches the 50-rule batch limit or misses its window, check the recurring heartbeat and backlog before an approved replay. The database serializes each occurrence. This path creates drafts only. For recovery, stop scheduling first and revoke the dedicated role grant or rotate the scheduler secret. Leave generated drafts and history intact. This migration adds only a role and function and can be recovered without reversing a data migration. [Production baseline and release gates](settings-production-readiness.md)

## Verification

- The database role can execute the fixed-time wrapper. Authentication roles cannot run it, and the scheduler role cannot read drafts, generate against a caller-supplied date or claim collection jobs. Fresh and upgrade checks used fictional records.
- Two simultaneous authenticated API requests over a TLS-verified local PostgreSQL connection created exactly one draft with the original prices and one run record. A replay produced zero additional copies. Missing authentication and mismatched database hostnames were rejected.
- The collection engine now scopes rule source identity to its workspace. Reapproving the same version in one workspace retains its initial approval details. A modified editor copy cannot change either approved definition. No payment code was changed.
- The runtime uses Psycopg 3.3.9 (LGPL-3.0-only), with libpq 18.6 in the verified Linux build. [Psycopg release notes](https://www.psycopg.org/psycopg3/docs/news.html#psycopg-3-3-9)
- `202612070008_recurring_draft_runner_access.sql` SHA-256 `c0a8d6ceada2d78be2fbe2914e0494889727fe57f0372ed72c926671f122732b`
