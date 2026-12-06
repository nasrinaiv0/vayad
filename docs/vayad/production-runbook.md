# Vayad production runbook

Status: **not released.** Engineering gates are tracked in `autopilot-progress.md`. Steps marked ★ need the owner's explicit approval and are never run by an agent.

## 1. Release gates (all must be true)

| Gate | Evidence | Owner |
|---|---|---|
| Exact-head CI green (`verify`, `draft-isolation` incl. DB isolation + race) | GitHub Actions run for the release SHA | Engineering |
| Independent review findings resolved | PR #11 review record | Engineering |
| Apple `apple-verify` green on Codemagic | Codemagic build log | ★ Owner starts the run |
| Visual approval of new automation UI and native app | Screenshots in PR | ★ Owner |
| Legal/tax: BIR invoicing, Data Privacy Act, terms, privacy policy, retention | Signed review | ★ Owner + counsel |
| Provider onboarding: Gmail/Outlook app review, PayMongo/Maya merchant + sandbox | Provider dashboards | ★ Owner |
| Production governance: draft PR #10 currently serves `vayad.nasrinai.com` | Decision recorded | ★ Owner |

## 2. Database migration (Supabase) ★

1. Take a fresh backup (Supabase dashboard → Database → Backups) and note its timestamp.
2. Apply to a Supabase **branch** first: `supabase/migrations/202612070001_automation.sql`; run `supabase/tests/automation.sql` against the branch with test identities.
3. Review advisors (security + performance) on the branch; fix any finding.
4. Apply to production in a maintenance window. The migration is additive (new tables, nullable columns on `workspace_clients`).
5. Rollback: drop the new objects in reverse order (functions, policies, tables created by the migration) and the four added columns on `workspace_clients`. Restore from the backup only if data written after the migration must be discarded.

## 3. Worker ★

- The scheduler/worker (`services/api/engine.py`) must run as a long-lived process, **not** a Vercel function. Options: a small container (Fly.io, Railway, Render) or Supabase Edge cron calling a worker endpoint. Choose by cost.
- It connects with a dedicated database user granted `vayad_worker` only; never the service-role key in any browser bundle.
- Run every minute: `claim_jobs(worker, now(), interval '5 minutes', 20)`, process, record outcomes. Lease expiry recovers crashed workers; `dispatch_pending` jobs are reconciled with the provider before any retry.
- Feature flags stay off until approvals: `issuance`, `email_live`, `payments_live`.

## 4. Secrets and configuration ★

| Secret | Where | Notes |
|---|---|---|
| `VAYAD_JWKS_JSON`, `VAYAD_JWT_ISSUER` | API (Vercel env) | Supabase JWKS (public keys only) |
| Webhook signing secrets (2 for rotation) | Worker/API env | ≥ 32 bytes; rotate by adding the new one first |
| OAuth client IDs/secrets | Worker env (secret manager) | Refresh tokens stored as `vault://` references only |
| Apple Distribution certificate and App Store provisioning profile | Codemagic iOS code signing identities | Used by `apple-ios-archive` for `com.nasrinai.vayad` |

`VAYAD_DEMO_FIXTURES` must be unset in production (the API also refuses it when `VERCEL_ENV=production`).

## 5. Release sequence ★

1. Merge order: PR #10 into its base, then PR #11 (or retarget #11 to `main`), each with green exact-head CI.
2. Promote a reviewed preview deployment to production; confirm aliases.
3. Smoke test with two real test accounts: sign-in, private drafts/clients isolation, template sample PDF, settings.
4. Apple: run `apple-ios-archive` using the approved API origin and review the signed IPA. If separately approved, upload it to App Store Connect for internal TestFlight testing, then follow App Review with the required privacy disclosures. [Build and connection instructions](../../apps/apple/README.md)

## 6. Monitoring and incidents

- Watch: API 5xx rate, worker heartbeat (jobs claimed per minute), dead-letter count, `unknown` delivery outcomes, payment events in `review`.
- Incident: pause all automation with `workspaces.automation_paused = true` (per workspace) or set `email_live` off globally; jobs then skip with a recorded reason and nothing is sent.
- Payment disputes and unknown sends always route to owner review; never auto-refund or auto-resend.
