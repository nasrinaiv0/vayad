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
