# Codex invoice persistence checkpoint

December 7, 2026 UTC. Codex owns the database, financial invariant, and private server repository work. Base `381b07d977829d510db11a6551c8ac2fa45acae9` is the current PR #16 integration stack, including the ledger binding and recurring-draft migrations. This slice adds a private transaction for numbering, storing immutable issued snapshots, deduplicating retries by invoice ID and recording an audit event. Python remains authoritative for exact totals and canonical snapshot construction.

Plan to test fresh and upgraded PostgreSQL 17.12 with fictional data, including owner/admin and tenant authorization, two concurrent requests for the same invoice, conflicting retries and rollback after a failed write. The repository requires a trusted server connection using a narrowly granted role. The FastAPI capability and public routes stay draft-only while tax approval, hosted identity, qualified legal review and live release gates remain open.

Claude Opus owns web frontend and native UI implementation. Codex owns the native build pipeline and interfaces. No UI files belong to this scope. The existing Codemagic pull request stays separate and its first Xcode run requires the account connection and owner-approved runner execution. [Codemagic PR](https://github.com/nasrinaiv0/vayad/pull/13)

## Verified in isolation

- PostgreSQL 17.12 passed all SQL suites on a fresh install, including private function grants, viewer denial, client scoping, exact minor units and one issuance audit record. The existing queue, numbering, webhook and recurring-draft race suites passed.
- A separate database was first migrated through `202612070009_business_profiles.sql` with a historical EUR invoice and a custom sequence. The upgrade preserved both, then passed the issuance permission and concurrent-retry tests.
- Real concurrent psycopg sessions returned the same invoice and digest, rejected changed snapshot inputs, and reused the number after an aborted transaction. The 86-test Python suite, strict mypy and Ruff passed. The FastAPI capability and public route smoke check confirmed draft-only behavior.
- Migration SHA-256 `d59dc9899c7c8b6b5e6db803c19a2620319d38c816ddc82a989870ff6123bf27`.

## Operational boundary

Before any hosted change, reconcile sequence values against historic invoice numbers, confirm backup and restoration evidence, and verify the dedicated `vayad_invoice_issuer` grant on a clean, narrowly scoped server identity. The migration reserves an exhausted counter value so the final legal range value can be used. Prefer disabling access by withdrawing the private role and leaving issued records intact. Restore the prior counter constraint only after confirming that no counter reached the sentinel. Preserve all invoice and audit rows in any recovery.

The next server dependencies are a trusted workspace-authorized issuance route that enforces qualified market approval and verifies approved draft inputs, plus durable Autopilot job/outbox processing and provider onboarding. No client migration or user-facing change is required by this slice. Independent review is pending. [Release gates](security-release-gates.md)
