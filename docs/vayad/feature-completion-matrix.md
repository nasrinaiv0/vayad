# Completion register

For the 22 December handover, use the [current remaining work and acceptance criteria](next-agent.md) and [earlier verification record](verification-2026-12-21.md) first. The table below preserves earlier findings. Later changes include 40 migration digests, missed-run review and native simulator checks. Production readiness still needs separate evidence.

All entries owned by Codex. Production disabled for all candidate changes. Candidate commit and PR are recorded by checkpoint in the linked PR history, pending until publication. Acceptance requires independent review. See production-release-evidence.md for historical checks.

| ID | Priority | Component and path | Status | Cause and required evidence |
|---|---|---|---|---|
| DB1 | P0 | supabase/operations, tools/verify_cx13_migrations.py | Partially implemented | Manifest stops at CX13. Cover later migrations and detect equivalent objects before rollout. |
| DB2 | P0 | supabase/migrations, supabase/tests | Partially implemented | Advisor fixes unapplied. Preserve quota attempts, RLS and old clients, prove fresh and restored upgrade. Hosted backup pending. |
| AUTH1 | P0 | apps/web/src/features/account | Partially implemented | Reconcile orphan callback recovery, test cancellation and stale state, obtain hosted OTP, MFA and OAuth evidence. |
| REL1 | P0 | vercel.json, workflows, tools | Partially implemented | Main ahead of production. Verify source, DB and alias before controlled release. Protection and approval pending. |
| INV1 | P1 | services/api/invoicing.py, draft_persistence.py | Production disabled | Snapshots and archive require migration, paid account and cross-device acceptance. Issuance needs accounting approval. |
| BILL1 | P1 | subscription_access, apps | Sandbox only | [Server restore checks](play-billing-sandbox.md) tested with generated data. Real sandbox purchases, client flows and durable reconciliation remain open. No self-grants. |
| MAIL1 | P1 | services/api/mail*, supabase/proposals | Production disabled | Missing DB objects and provider acceptance. Test reconnect, revocation, retries and uncertain delivery. |
| JOB1 | P1 | services/api/group_discovery.py, supabase | Partially implemented | Exact-day match misses downtime. Require one review, zero late jobs, no replay. |
| PAY1 | P1 | services/api/payment*, maya.py, paymongo.py | Production disabled | Verify merchant events, allocation, disputes, replay and edge admission before live use. |
| PRIV1 | P1 | services/api/personal_export.py | Partially implemented | Privacy proposal and retention review pending. Verify Free export and deletion requests. |
| AI1 | P2 | assistant.py, apps/web | Partially implemented | Static help and local import only. Direct spreadsheet, scan and voice need consent and provider tests. |
| WEB1 | P2 | apps/web | Partially implemented | Verify browser, offline, update safety, motion, visual and field metrics. |
| NAT1 | P2 | apps/apple, apps/android | Blocked by infrastructure | SDK, device, accessibility and billing acceptance required. |
| REG1 | P3 | docs/vayad, market_data.py | Blocked by owner decision | Regional invoicing, retention, processor and store disclosures require qualified review. |
| OPS1 | P3 | production-runbook.md, services/api | Partially implemented | Prove monitoring, rollback and approved backup restore. |
| DB3 | P0 | supabase/proposals/settings-session-assurance.sql | Verified in isolation | Replaced subscription gate in proposed order. Target inner function and test Free denial after settings. Hosted proposal withheld. |

DB1 and DB2 implementation checks are Verified in isolation for the initial 35-file chain. Production restoration and advisor clearance remain outstanding.

| ID | Priority | Component | Status | Evidence and remaining requirements |
|---|---|---|---|---|
| DB4 | P0 | services/api/database.py | Verified in isolation | Previously checked membership only. Require one safe role, no parent permissions. Disposable login tests passed. Require monitor provisioning. |
| JOB1 update | P1 | group_discovery.py and 20261219155800 | Verified in isolation | Two workers, restart, one missed hold, no late assignments and one timely enrollment. Production disabled pending volume and owner review. |

PRIV1 bounded personal export is Verified in isolation. On a synthetic post-subscription database the previous export failed the cross-tenant retention test. The new private projection passed post-upgrade and fresh tests including Free, expired entitlement, revoked session, MFA, size limits and tenant separation. Other PRIV1 features remain Partially implemented.
