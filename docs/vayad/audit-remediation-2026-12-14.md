# Vayad P0–P2 audit remediation — 2026-12-14

## Before the candidate commit

Owner-authorized scope: fix reproducible issues, verify production backup restoration before schema writes, preserve all 42 Vercel entries, merge only eligible exact-head PRs, no paid execution or unauthorized production promotion.

Verified starting head for PR #27: `028163661155e827176efa1b2c969b2b62884bee`. Main: `c36deb814e89a509113f253681ecc71951e823fd`. Live alias: deployment `dpl_AnQXt4gZwJQvF5RtVtXG6toVnub5` (source `ac473eb8238192b387ba90f4b10bda8b51d3da40`). No environment values read or edited. The project has 42 entries, all with comments, 38 distinct keys.

## P0: production data and dependency gates (HOLD)

- Hosted migration ledger records through 019, 14 migration records. Metadata-only catalog check found no collection heartbeat or provider-circuit tables and none of the four searched prerequisite functions/relations. The client table, auto-RLS event function and existing collection checkpoint function exist.
- The reviewed runbook requires a fresh production backup, checksum, protected storage and an isolated restored rehearsal. This session has no authorized backup artifact, protected restore environment or PostgreSQL restore executable. Synthetic CI restore is not production-backup evidence. No hosted schema writes, restore or credential changes.
- Preserve immutable numbered migrations. Pending exact source blobs:
  - 020 collection heartbeat: `63e96013e48811323e1925f027e8d360a5abb7af`.
  - 021 design recovery circuit: `4267372726ab1bdecd5ca10ab0d5866edc528097`.
  - 022 advisor hardening: `f75b26bbb8a94f113f48cddfe052cf4c868dfb4f`.
  - 023 checkpoint open items: `efb75bf06a3d117ee6836f16d52ed7177a656a52`.
- Reconcile hosted ledger and restored catalog before forward migrations. CX13 remains open; do not treat successful migration 019 creation as proof its late-bound dependencies exist. Rehearse proposals in the checked-in workflow order: market currencies, complete draft storage, session assurance, personal privacy, personal summary, corrections, collection controls, mail OAuth state, credential vault, enrollment, discovery, payment portal, sandbox settlement, then mail connections. Promote approved prerequisites into a tracked forward migration, with replay and mixed-ledger tests, rather than modifying applied files or applying unreviewed proposals blindly.
- Advisor read: security categories include RLS-without-policy (info), anonymous and authenticated SECURITY DEFINER execute (warnings), leaked-password protection (warning); performance categories include unindexed foreign keys, no primary key, unused indexes and multiple permissive policies. 022 addresses specific ACL/index/policy issues, not every advisor. Review the exact affected objects after isolated restore; keep intentionally private deny-all tables private; do not remove workload indexes blindly.
- CX16 late enrollment, CX22 rate-limit design, CX25 mailbox identity/security review and CX27 migration review remain open. Keep live provider, worker, sandbox and paid capabilities gated.

## P1: reproducible accessibility defect

Prior exact-head Invoice foundation run 49190703767, job 151324903947: 183 passed and 5 failed. All failures were the dark template `.sample-link` color-contrast rule (sweep plus 320, 390, 834, 1440 widths). The last borderless override uses a neutral surface but retains `--on-accent`. The selected tile also removes its focus outline.

Candidate changes only the affected view CSS and a focused assertion in the existing template Playwright suite. Use `--text` on the neutral sample link, preserve disabled controls' muted color, suppress selection-only outline only when not keyboard-focused. Preserve existing tests, invoice artwork and no-border design.

Offline OpenAI Chromium fixture using the retrieved CSS rules and design-token values: 16 browser cases (original and corrected; four widths, two themes). All 8 corrected cases pass; dark original 1.128:1, corrected 13.368:1. Light corrected 13.954:1. Selected tile has solid 3px keyboard outline, sample link remains borderless and >=44px high, no viewport overflow; no external requests. This is isolated CSS evidence, not a full app build or WCAG conformance claim. Full exact-head GitHub checks are still required.

## P2: release and merge gates

GitHub repository is public; the exact tree contains two workflows, each using standard ubuntu-latest jobs, no secret references or deployment commands. Vercel config has git.deploymentEnabled=false. Do not provision a billable sandbox, call providers, create a Vercel build or change the production alias. Recheck deployment history after any ref update.

PR #22 and #26 had green exact-head CI; #24 green on its historical head but conflicts with updated #22; #23 is reference only. #27 failed its previous head. No merge until stack blockers, independent review, exact-head CI, base reconciliation and release safeguards are satisfied. Main was verified unprotected; establish required checks/review through the repository administrator before merging. Do not force-push or change existing branches except guarded fast-forward of #27 for this scoped fix.

No secrets, backup contents or customer data in this record. No store publication, hosted migration, payment/email activation or production promotion.
