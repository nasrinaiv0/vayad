# Forward migration preflight — 2026-12-14

Pre-commit scope: preserve the verified detached integration 91720e124b067c34042d24ba20d31be14359873a, all production safeguards and 42 Vercel environment entries. No application code, existing migrations, CI workflows or production configuration changes. No production DDL, credential change, backup restore, provider activation, branch advance or paid infrastructure.

## Evidence

- Hosted PostgreSQL 17.12: ledger has 14 historical records and ends at 20261209025840 (019). All four group workflow tables from 019 exist. The ten sentinel objects for six CX13 proposal files are absent; two mail sentinel tables are absent. The 020 heartbeat, 021 circuit and three 022 indexes are absent. The checkpoint function exists from earlier history; its presence alone does not prove migration 023 has been applied.
- The read-only SQL in this record was executed successfully against the hosted catalog; it checks existence, not equivalent definitions or complete security acceptance. No customer rows or credentials accessed.
- The manifest records Git blob IDs for four pending numbered migrations and the fourteen proposals in their exact existing synthetic CI rehearsal order. The six CX13 candidates are the dependency closure inferred from the reviewed SQL references and headers, not a separately validated minimal migration bundle. Maintain the tested order and review inter-proposal dependencies before promotion.
- Never rewrite migration 019 or repair history based only on filenames or object presence. Reconcile exact definitions, privileges, policies, constraints, roles, indexes and ledger state against a securely restored copy.

## Operator gates

1. Establish an authorized protected no-additional-cost recovery environment on an existing computer with PostgreSQL 17, Supabase CLI and encrypted storage. Verify TLS, backup scope, checksum and restore evidence as required by production-runbook.md. Keep real backups and credentials outside the public repository, chat and CI.
2. On the restored database, compare the complete schema and migration ledger. Verify storage/auth/managed configuration coverage separately.
3. After review, generate tracked forward migrations using the Supabase CLI, following the tested dependency order. Promote reviewed proposal source rather than maintaining duplicate executable SQL. Update CI to avoid reapplying promoted proposals; test both clean numbered-only install and upgrade from the actual restored ledger. Do not promote sandbox settlement or mail capabilities merely because synthetic tests pass.
4. Verify identity, tenant isolation, balances, grants, replay/concurrency and advisor acceptance. Keep feature flags disabled; obtain independent approval and branch protection before release.
5. Apply only approved exact SQL and record hashes, pre/post evidence and rollback/forward recovery. No production restoration or promotion is authorized merely by this preflight.

The integration candidate and this record remain detached. Actual production restore, tracked migration generation, security review and hosted application remain incomplete. No PR is marked eligible on the basis of this inventory.
