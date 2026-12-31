# Vayad Codex release record

> **Historical baseline.** For PR #73, check the [publishing checklist](publishing-checklist.md), [current service access](release-access.md) and [migration order](store-lifecycle.md#before-any-change). Recheck the deployed revision and migration history before acting.

Vercel serves the approved draft-only web build `5adca788d4a31ba6bebc1a5c5832b9fc9a49bc2a` from PR #15 as deployment `dpl_8cY2wLEevnuoi9o7oXiJwCPfJQNf`. The production scheduler is inactive. This candidate starts from draft PR #17 at `b87882314927a976cd49d7386a4be8b86c33f225`, which includes PR #16 and adds private invoice issuance persistence. Draft PR #18 contains a separate Auth rate-limit operator command. The owner authorized merges for completed PRs. Hosted migrations, deployment, provider activation, charges and native distribution require separate approval.

## Candidate behavior

| Area | What the candidate implements | Release dependency |
| --- | --- | --- |
| Workspace identity | Signed Supabase access tokens and a caller-scoped role lookup with current stored session and MFA checks. Personal scope derives from the verified account. | Hosted two-account MFA, authorization and revocation rehearsal. Configure the matching project issuer, public JWKS and publishable key on the API. Provider policies that only evaluate at refresh follow the provider's token lifetime. |
| Business profiles and personal export | RLS applies account assurance to profile data. New or edited profiles require a valid use value. The records endpoint includes the account's own profile and update timestamp. | Claude reviews the MFA path and includes the optional `business_profile` field in the Settings download. Existing profiles without a use value remain available to their authorized owners and need owner correction before the constraint is validated. |
| Issuance | A private write atomically allocates a number, persists the immutable snapshot and records an audit event. New issuance requires unexpired, unrevoked Philippine market clearance recorded by a database operator. Replays preserve the committed number. | Qualified BIR and privacy review, approved business and tax data, and a reviewed owner/admin issuance flow. The API still exposes draft capabilities. |
| Collection automation | Bounded worker settles eligible internal outcomes and keeps uncertain dispatch outcomes for owner review. | Durable enrollment and queue creation, staging worker host, and end-to-end review. Outbound delivery and payment connections remain pending. See [the collection worker runbook](collection-worker.md). |
| Premium design generation | PostgreSQL reserves up to six attempts per verified account per rolling hour and applies a shared rolling daily budget before any outbound request. A disabled or unavailable quota uses the built-in collection. | Activation requires a reviewed paid budget, credentials, and a Claude-owned change to send verified identity with the design request. |
| Apple build | Manual Codemagic workflows for unsigned simulator and Mac checks and for a signed iOS artifact. The privacy manifest declares the first-party UserDefaults reason. | A real Xcode run, packaged-manifest and device checks, privacy disclosures, signing and distribution approvals. No Android project is present. See [the Apple build guide](../../apps/apple/README.md). |

The Philippines remains the first jurisdiction for qualified review. The tax, privacy and store requirements still require documented approval before customer invoicing or distribution. Other markets need their own review. See [the Philippines release gates](settings-ph-release.md).

For an authorized design staging rehearsal, enable login on the exact scoped `vayad_design_api` role and provision its credential in the deployment secret store. The server checks the session's login name. The role is `NOLOGIN` until provisioning, and its budget starts unset. Set the reviewed daily limit in `vayad_private.design_generation_budget` and use a single-host TLS-verified PostgreSQL URI. Unset the limit or the OpenRouter API key to stop new provider attempts. Committed reservations can finish in flight.

## Dedicated database logins

Codex prepared the [operator script](../../supabase/operations/vayad-database-logins.psql)
for `vayad_recurring_login`, `vayad_collection_login`, and `vayad_design_api`.
Each worker login can assume its assigned runner for a transaction. The design
API connects directly as its existing scoped role. Run the script interactively
with PostgreSQL 17 `psql`, and store the connection URIs in the server-side
secret store using the variable names in the script.

On 9 December 2026, all three logins authenticated with SCRAM passwords in
an isolated PostgreSQL 17.12 rehearsal with synthetic data. The test verified
the allowed role switches, denied cross-role and direct table access, and
confirmed that rerunning the script leaves existing credentials intact.

The hosted catalog check found that collection still needs the
[worker heartbeat routine](../../supabase/proposals/collection-worker-heartbeat.sql)
and that the design API's quota calls need the routines defined in the
[design recovery proposal](../../supabase/proposals/design-recovery-circuit.sql).
Recheck those dependencies in staging before activating either service.
Hosted provisioning is pending separate owner authorization.

## Production database baseline

Supabase project `zeuvupohuhhmlwhcomnb` records the following versions. The recorded SQL was checked against the corresponding repository migrations. Retain the platform history and reconcile it before a future `supabase db push`.

| Platform version | Repository migrations represented |
| --- | --- |
| `20261206105148` | `202612060001_personal_drafts.sql` |
| `20261206105154` | `202612060002_personal_clients.sql` |
| `20261207015618` | `202612070001` through `202612070008`, in order |
| `20261207083236` | `202612070009_business_profiles.sql` |

The pending rollout starts at `202612070010`. The four historical versions above were reconfirmed through read-only hosted migration history on 2026-12-07. Verify the migration history and catalog again before rollout. Use a restored backup for staging, record pre/post counts and sequence values, and check Supabase advisors. Schedule a maintenance window for policy, grant and constraint changes. Recovery begins by stopping scheduler invocations and keeping release gates closed. Preserve immutable issued records and unresolved dispatch evidence. See [the production runbook](production-runbook.md).

| Pending migration | SHA-256 |
| --- | --- |
| `202612070010_private_invoice_issuance.sql` | `d59dc9899c7c8b6b5e6db803c19a2620319d38c816ddc82a989870ff6123bf27` |
| `202612070011_verified_workspace_identity.sql` | `eddbc7496e7809ab41a1b721a6a3e78c56d2fb36a579dcc617ce371c4f5a189c` |
| `202612070012_collection_worker.sql` | `86395263bda7ba3f0cee108e9b8baec36bf3a33a712e9120d9da4dc357e389cd` |
| `202612070013_design_generation_quota.sql` | `00936d790f30d6f266bd55ed9d9d103e9f71f20cb2f423e3bed5a97da969c517` |
| `202612070014_business_profile_assurance.sql` | `2e40826e5fabd2997ea0669a1a5a0a03ad8c2e026d92dacec9ec4afaad54949b` |
| `202612070015_require_atomic_invoice_numbering.sql` | `2391080a4f89554f2cdf6c5389e474747c2ce72f881c7da2c0c9158dd6c15e57` |
| `202612070016_invoice_issuance_release_gate.sql` | `c3d7ca535e25199342638a6139ded0d0a158532a88888bb1327884015aafa0d2` |

## Verification and merge

Use exact-head GitHub Actions results for the release decision. The PostgreSQL suites exercise fresh install and upgrades from the draft-only baseline and from the private-issuance schema. Test identities and data are synthetic. Run hosted integration, visual acceptance, and Apple checks on their actual platforms before approving a release.

A separate Codex review found that an expired collection occurrence could act after a worker outage, and that immediate validation of the stricter profile constraint could reject a historical row. The worker now checks actual claim time. The profile migration preserves historical rows and enforces the stricter check on writes. The review also confirmed that production capability flags stay disabled and both `main` and the candidate are excluded from Git-triggered Vercel deployment.

The open integrated branches are still drafts. PRs #6 and #7 conflict with main and their work is represented in the integrated stack. PRs #10, #11, #14 and #15 carry successive changes. PR #16 integrates the later UI and settings work. PRs #17 and #18 build on #16 separately, and PR #13 contains Apple build changes. Resolve dependencies, record independent reviews and verify the exact resulting heads before merging. Git-triggered deployment remains disabled for main and this candidate.
