# No-backup development strategy — CX13 migration candidate

Prepared before source commit under the owner's explicit 2026-12-14 instruction: continue from c67769116ca872011d3a7394d7bbae2c2dfaa130; no production SQL, paid execution or production promotion.

Starting evidence: PRs #22, #24, #26 and #27 have both exact-head workflows green. No independent approval is recorded; main is unprotected. The live alias remains dpl_AnQXt4gZwJQvF5RtVtXG6toVnub5, 42 Vercel entries and descriptions are unchanged, and git.deploymentEnabled=false. Repository is public; use only standard GitHub-hosted Linux jobs, without production credentials.

## Scope and acceptance

- Retain applied migrations 001–019 and existing numbered 020–023 unchanged. The six CX13 prerequisites are identified by the previously committed exact-blob inventory. Do not promote the separate mail, privacy/settings, payment or sandbox proposals by implication.
- Generate actual filenames using the checksum-pinned Supabase CLI 2.81.3 in an isolated temporary directory. Preserve each reviewed proposal's bytes and dependency order; use the generated names only after verification. No hand-invented timestamp, production link, db push, migration repair or remote database URL.
- Rehearse the six generated files after 023 on two disposable PostgreSQL databases: clean install, and restored synthetic 019 baseline with historical draft fixture. Verify group tables, required RPCs, scoped grants and data retention. Exercise invoice corrections, collection controls and enrollment against fictional identities. Capture exact generated paths and Git blob hashes; do not upload any database dump.
- The existing proposal workflow remains unchanged until generated migration paths are recovered. Only after both rehearsals pass, move the six exact SQL blobs into tracked migrations, update CI to avoid duplicate application, update documentation links, and rerun full CI. This is development acceptance, not proof of production restoration or authority to apply hosted SQL.
- CX25 Outlook mailbox binding needs separate security work and owner-approved provider permissions. Existing mail scopes and live-send gates are preserved. No external provider requests in these tests.
- Independent reviewer/session and repository branch protection remain mandatory; never self-approve or merge the draft candidate. Preserve all existing PRs and detached commits.

No customer data, credentials, production backup or paid service is required for this synthetic development work.

## Tracked migration promotion — verified source checkpoint

Prepared before committing. Recovery commit e07aea125aee83e768bf7772951c8ed8fc7e86d5 and its successful CX13 workflow 49213729485, job 151399195788, were verified again. The saved manifest a574544f6f5df14484f95025a85d8077a33951ef exactly matches the final six CLI-generated filenames and Git blob IDs in the successful job log and original proposal tree. The synthetic clean install, synthetic 019 restore, database privilege checks, corrections, enrollment, concurrent worker and replay checks passed on that source head.

Promote the six existing blobs unchanged into their exact numbered paths and retire their duplicate proposal paths; preserve all 25 pre-existing migration blobs. The new immutable inventory retains source identities and original paths. CI verifies historical and promoted hashes, executes the numbered files once, retains the legacy baseline regression suite and separately tests the complete numbered clean installation and 019 upgrade. Eight unrelated proposals remain separately gated. The currency catalog generator validates the reviewed SQL and must never rewrite historical migrations. Future currency changes require a new reviewed forward migration.

This is a development-only candidate. New exact-head CI is required. Historical CI success is not new-head acceptance. No production restore or hosted migration, no credential or environment changes, no paid execution and no production promotion. Main and existing PR heads remain unchanged. All 42 Vercel entries and descriptions and live deployment dpl_AnQXt4gZwJQvF5RtVtXG6toVnub5 were verified before the change. Independent review, branch protection, mailbox identity and payment rate-limit release gates remain open.
