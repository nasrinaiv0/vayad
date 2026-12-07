# Vayad production runbook

The web app serves the approved draft-only build. Consult the current [Codex release record](codex-readiness.md) for the deployment SHA, database history and release blockers. Steps marked ★ require separate owner authorization.

## 1. Release gates (all must be true)

| Gate | Evidence | Owner |
|---|---|---|
| Exact-head CI green (`verify`, `draft-isolation` incl. DB isolation + race) | GitHub Actions run for the release SHA | Engineering |
| Independent review findings resolved | Exact release PR review record for each affected domain | Engineering |
| Apple `apple-verify` green on Codemagic | Codemagic build log | ★ Owner starts the run |
| Visual approval of new automation UI and native app | Screenshots in PR | ★ Owner |
| Legal/tax: BIR invoicing, Data Privacy Act, terms, privacy policy, retention | Signed review | ★ Owner + counsel |
| Provider onboarding: Gmail/Outlook app review, PayMongo/Maya merchant + sandbox | Provider dashboards | ★ Owner |
| Production governance | Reviewed release SHA and recorded authorization for any rollout | ★ Owner |

## 2. Database migration (Supabase) ★

1. Take a fresh backup, record its timestamp and rehearse restoring it in an isolated database.
2. Compare the restored catalog and recorded migration history with the [release record](codex-readiness.md). Reconcile the different platform versions before using Supabase CLI migration automation.
3. Apply the reviewed pending migrations to an approved staging branch. Run the isolation and race suites, check privileges, and review the security and performance advisors.
4. With the release feature gates off, apply the exact reviewed forward SQL during the approved window. Monitor locks, before and after row counts, sequences and policies.
5. For recovery, stop worker schedules, disable affected paths and preserve recorded data. Use a reviewed forward fix or an authorized restore after assessing writes made after the backup. Keep an MFA-capable web build available.

## 3. Worker ★

- Rehearse the bounded PostgreSQL worker with fictional jobs and a dedicated `vayad_collection_runner` login on an approved staging host. Use the [collection worker runbook](collection-worker.md).
- The worker records internal collection outcomes, skips outbound actions and holds expired dispatches for owner review. Complete durable enrollment and provider reconciliation before approving customer workflows.
- Keep `issuance`, `email_live` and `payments_live` disabled until their release gates pass.

## 4. Secrets and configuration ★

| Secret | Where | Notes |
|---|---|---|
| `VAYAD_JWKS_JSON`, `VAYAD_JWT_ISSUER`, `VAYAD_JWT_AUDIENCE`, `VAYAD_SUPABASE_PUBLISHABLE_KEY` | API (Vercel env) | Public JWKS and publishable key for the same Supabase project |
| `VAYAD_COLLECTION_DATABASE_URL`, `VAYAD_DESIGN_QUOTA_DATABASE_URL` | Worker or API server | Separate scoped logins and verified TLS |
| Webhook signing secrets (2 for rotation) | Worker/API env | ≥ 32 bytes; rotate by adding the new one first |
| OAuth client IDs/secrets | Worker env (secret manager) | Refresh tokens stored as `vault://` references only |
| iOS signing assets | Codemagic signing | The manual `apple-ios-archive` workflow exports a signed IPA |

`VAYAD_DEMO_FIXTURES` must be unset in production (the API also refuses it when `VERCEL_ENV=production`).

## 5. Release sequence ★

1. Resolve superseded branch dependencies without replaying previously deployed SQL. Obtain independent review and exact-head green CI for each candidate before marking it ready and merging.
2. After deployment approval, promote the reviewed candidate and confirm the expected aliases and commit.
3. Use two authorized test accounts to check sign-in, MFA, revoked access, private drafts and clients, sample PDFs and settings.
4. Run `apple-verify` on approved macOS CI. After signing approval, produce and check the IPA with `apple-ios-archive`. TestFlight and App Review follow separate authorization and approved privacy disclosures.

## 6. Monitoring and incidents

- Watch: API 5xx rate, worker heartbeat (jobs claimed per minute), dead-letter count, `unknown` delivery outcomes, payment events in `review`.
- Incident: pause all automation with `workspaces.automation_paused = true` (per workspace) or set `email_live` off globally; jobs then skip with a recorded reason and nothing is sent.
- Payment disputes and unknown sends always route to owner review; never auto-refund or auto-resend.
