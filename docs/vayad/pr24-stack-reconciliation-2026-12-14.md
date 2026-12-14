# PR #24 stack reconciliation — 2026-12-14

Documented before creating the candidate. Owner requested sequential merge remediation, with no paid execution, production promotion or weakening of release safeguards.

- Original #24: `553aa135f4dd13eb7843d98300debe6fba663c9c`; current #22: `78d7a0e7ddddd9fdc4e0ee8dfbfa2d025cdae5ef`; common ancestor: `79fb55508b52341fb4ccb055209fa92fb84686cd`.
- Exact comparison shows only two upstream files: this stack's Codex handoff and the December 13 PR audit. Removing the upstream audit block and its log entry reproduces the common-ancestor handoff exactly; the #24 handoff is the common-ancestor text followed by the Group Collection contract and December 9 master remediation. Concatenate the complete upstream handoff with the exact #24 suffix. Preserve the upstream audit file byte-for-byte.
- Merge parents: original #24 first, current #22 second. No force-push or source, workflow, SQL or environment changes. Vercel Git deployment remains disabled.
- This resolves the documentation conflict only. CX13 SQL prerequisites, CX25 mailbox security, CX27 migration review, required independent review and production-backup restoration remain separate gates. The merged stack still requires fresh exact-head CI and branch protection before a main merge.
- No credentials, customer records, provider activation, Vercel deploy or hosted SQL writes.
