# Main integration rehearsal — 2026-12-14

Prepared before commit for owner-authorized P0–P2 remediation. Detached candidate only; no branch update, deployment, production promotion or paid execution.

- First parent: reconciled PR #27 7c48d98c83c8dcf7d8671dddeab2d4da1bbc327b; second parent: main c36deb814e89a509113f253681ecc71951e823fd; shared ancestor 3675123652dadb5b34629d6a3d227ca5670bdd26.
- Complete recursive tree comparison identified four main-side changes. Preserve MEMORY.md, docs/vayad/codex-readiness.md and supabase/operations/vayad-database-logins.psql byte-for-byte. AGENTS.md adds only checkpoint workflow instruction 8 on main; retain the PR-stack charter and add this exact instruction without changing ownership or release gates.
- The downstream branch already preserves all three reconciliation documents. No other application, SQL migration, workflow, test, legal or asset changes. Operator login script is imported as source only; never execute against production without separate gates.
- 42 environment entries and comments, live alias dpl_AnQXt4gZwJQvF5RtVtXG6toVnub5 and main head verified unchanged. Existing PR heads are mergeable but fresh application CI is pending on #24, #26 and #27; prior #27 application and synthetic database restore passed.
- Hosted backup restore, tracked prerequisite migration review, mailbox identity security acceptance, exact-head independent review and main branch protection remain required. This candidate rehearses the combined tree; it does not merge any PR or establish release eligibility.
