# Continue Vayad development

> **Current handoff · 31 December 2026.** Read and update [HANDOFF.md](../../HANDOFF.md) for each checkpoint. It records the active PR, four pending migrations, verification and the next owner decision. The material below preserves earlier requirements and decisions. Check the [publishing checklist](publishing-checklist.md) before acting.

**29 December 2026 · Codex** — Continue on [draft PR #73](https://github.com/nasrinaiv0/vayad/pull/73). Start with the [publishing checklist](publishing-checklist.md) and the [current queue](codex-handoff.md). Verify the current branch and check results before relying on any snapshot below. The public release is on hold.

**Earlier handoff · 22 December 2026**

> **26 December 2026.** Read [what an invoice is today](invoice-workflows.md#what-an-invoice-is-today) before you change a word a
> person reads. "Draft" below is the code's name for an invoice, or describes the 22 December checkpoint.

Read [AGENTS.md](../../AGENTS.md) first. Check the live pull requests and the [next agent handover](next-agent.md) for the local reconciliation, missing work and acceptance order. The source snapshots below are fixed points for reproducing the checks. Each PR tracks subsequent commits and reruns. A successful build is evidence for that revision only.

| Work | Location at this checkpoint | Where to continue |
| --- | --- | --- |
| Web automation, approved schedules and history | [#42](https://github.com/nasrinaiv0/vayad/pull/42) merged into [main at e333bc4](https://github.com/nasrinaiv0/vayad/commit/e333bc4167b89808450901cf8360a305b7ac998c) | Use main as the baseline. Keep the currently approved rule separate from a newer saved draft. |
| Account access, privacy, design and mobile builds | [#43](https://github.com/nasrinaiv0/vayad/pull/43) on `codex/native-account-free-review`, source checkpoint [`2ac201120c8c0e648ae3fce22ac731017cc61a49`](https://github.com/nasrinaiv0/vayad/commit/2ac201120c8c0e648ae3fce22ac731017cc61a49) | Start here for the product experience. This draft contains #42. The branch name predates the sign-in decision. |
| Apple reminder editor and outcomes | [#44](https://github.com/nasrinaiv0/vayad/pull/44) on `codex/apple-reminder-preview`, checkpoint `6710c1a6597f9d770f162840dbbbd8a5e452a601` | Work on this draft separately. The draft includes #42 after a base refresh. The account changes remain in #43. Check the [Apple guide](https://github.com/nasrinaiv0/vayad/blob/6710c1a6597f9d770f162840dbbbd8a5e452a601/docs/vayad/apple-reminders.md). |

**The release requires sign-in before making or changing any invoice.** This supersedes the guest flow from #40. A checkout of main or #44 alone can still show older entry behavior. The current release also requires sign-in to view templates. Never restore unsigned invoice creation to resolve an integration conflict.

- [Resume with the release blockers](next-agent.md#resume-here-on-22-december). Check sharing authorization at use time first. The same record covers payment test cases, remaining approvals and evidence from the two source branches.
- [Change map](change-map.md) ties requirements, code, failure modes and commits together.
- [Earlier verification guide](verification-2026-12-21.md) records test scope, evidence, failure history and reproducible commands.
- [Mobile acceptance](native-acceptance.md) and [controlled release](controlled-release.md) cover the remaining release gates. Older entries in the [queue](codex-handoff.md) and [work record](claude-completion-record.md) preserve historical decisions.

## First ten minutes in a new checkout

Check the remote repository, local changes and open reviews before editing. Use a clean checkout for the test commands. The examples assume `origin` is the intended Vayad repository and the PRs are still open. If the branches moved, inspect the newer commits and repeat the affected checks. If a PR has merged, start from the verified integration revision on main and retire that PR's temporary checkout instructions.

```sh
git status --short --branch
git log -1 --format='%H %s'
git worktree list
gh pr list --repo nasrinaiv0/vayad --state open
for n in 43 44; do
  gh pr view "$n" --repo nasrinaiv0/vayad --json number,state,isDraft,headRefName,headRefOid,baseRefName,reviews,statusCheckRollup
  gh pr diff "$n" --repo nasrinaiv0/vayad --name-only
done
git fetch --no-tags origin main refs/pull/43/head refs/pull/44/head
```

The last command downloads the objects without switching branches. With GitHub CLI unavailable, inspect the linked PRs and use `git ls-remote origin refs/heads/main refs/pull/43/head refs/pull/44/head`. Use the **current** revisions for the next review. Confirm that both SHAs match the PRs you inspected. The commands below require both PRs to remain available. With no GitHub CLI, set the variables to the full SHAs from `git ls-remote`.

```sh
mobile=$(gh pr view 43 --repo nasrinaiv0/vayad --json headRefOid --jq .headRefOid)
apple=$(gh pr view 44 --repo nasrinaiv0/vayad --json headRefOid --jq .headRefOid)
base=$(git ls-remote origin refs/heads/main | cut -f1)
test -n "$base" && git merge-base --is-ancestor "$base" "$mobile"
test -n "$base" && git merge-base --is-ancestor "$base" "$apple"
git diff --name-status "$base"..."$mobile"
git diff --name-status "$base"..."$apple"
git merge-tree --write-tree "$mobile" "$apple"
```

The final command needs Git 2.38 or later. It computes a tree without moving a branch or changing the working directory. Stop on conflicts and review each side. Verify the running SwiftUI build separately. The 22 December source rehearsal with `2ac2011` and `6710c1a` produced `d3be9df40a2af473bc51e8befe9c672d6ee688d7`. The documentation follow-up changes the tree ID. Match the exact heads and checks in the PR descriptions. A failed ancestry check requires reviewing the intervening main changes before accepting a combined result. Preserve #43’s patched lock when integrating #44 and rerun both npm audits. See the [build notes](../../apps/android/README.md).

For a quick check after the [dependency setup](verification-2026-12-21.md), run these in a disposable #43 checkout with synthetic identities and no provider credentials. On #44 or the combined tree, also run `uv run --locked python -m tools.verify_apple_reminders` with Swift installed.

```sh
npm run build
npm run test:browser -- totals-contract.spec.ts plans-and-device.spec.ts session-validity.spec.ts
uv run --locked pytest -q services/api/tests/test_invoice.py services/api/tests/test_review_findings.py services/api/tests/test_automation.py
python3 tools/verify_cx13_migrations.py
sha256sum --check supabase/operations/migrations.sha256
```

## Next work in priority order

| Priority | Action and owner | Evidence needed to close it |
| --- | --- | --- |
| 1 | Codex checks account configuration and provider returns with the authorized identity administrator. | Repeat the public fallback check recorded below. On an approved test build, verify Apple consent, private relay, cancellation, retry, email code, MFA and sign-out. Reopen and use Back after logout. No account content may reappear. |
| 2 | Codex rehearses #43 and #44 together without merging either PR. | Keep #43's Settings links, privacy controls and session checks. Keep #44's external reminder view and remove the superseded inline preview only once. Run the cross-language test, native unit suites and interactive checks. Verify drafts never change when editing a preview. |
| 3 | Codex and the owner check devices and accessibility. | Record exact revisions, OS, toolchain, screenshots and results for iPhone, iPad, Mac and Android. Test large type, VoiceOver, TalkBack, motion preferences, keyboard, split view, file picker cancellation, app lock and interrupted sessions. |
| 4 | Codex checks operational readiness with the responsible service, legal and release owners. | Rehearse database upgrade and recovery in isolation, test provider revocation and deletion fulfillment, reconcile privacy notices and retention, confirm billing and delivery boundaries, then record explicit approvals separately. |

On 21 December the public `/vayad-auth.json` fallback returned HTTP 404. Native Apple sign-in can use an embedded public client key instead. Inspect [the Apple setup](../../apps/apple/README.md) and [Vite configuration](../../vite.config.ts) before diagnosing a provider error. The HTTP result alone does not identify the cause of an Apple consent failure. Keep the approved account origin pinned. Keep Android on email codes until a native provider return is verified.

## End every work session with a recoverable checkpoint

1. Confirm scope, branch, worktrees, PR base, applicable instructions, permissions and CI triggers. Preserve other contributors' changes. Keep credentials, private notes, account data and device captures out of public Git.
2. Reproduce a defect, fix it and run relevant checks. Update the change record, queue and PR evidence. Distinguish code review, automated tests, real-device results and release approval.
3. Before context or time runs low, stage the intended files, inspect the staged diff and run `git diff --cached --check`. Commit and push to the appropriate existing PR branch without force. Verify the remote PR head and tree. If a publication tool uses different commit metadata, compare trees and record both commit IDs locally.
4. Record failures, pending checks, next action and owner. Confirm the working trees are clean. Keep draft PRs open for review. Merging, production rollout, hosted migrations, sending, payment operations, signing, store publication and new costs require separate authorization.
