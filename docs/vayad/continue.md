# Continue Vayad development

**Engineering handoff · 21 December 2026 · Codex**

Read [AGENTS.md](../../AGENTS.md) first. Then check the live pull requests. The source snapshots below are fixed points for reproducing the checks. Each PR tracks subsequent commits and reruns. A successful build is evidence for that revision only.

| Work | Location at this checkpoint | Where to continue |
| --- | --- | --- |
| Web automation, approved schedules and history | [#42](https://github.com/nasrinaiv0/vayad/pull/42) merged into [main at e333bc4](https://github.com/nasrinaiv0/vayad/commit/e333bc4167b89808450901cf8360a305b7ac998c) | Use main as the baseline. Keep the currently approved rule separate from a newer saved draft. |
| Account access, privacy, design and mobile builds | [#43](https://github.com/nasrinaiv0/vayad/pull/43) on `codex/native-account-free-review`, source `a96e526fd38c02ae93d9e19c8033f62f66ad276b` | Start here for the product experience. This draft contains #42. The branch name predates the sign-in decision. |
| Apple reminder editor and outcomes | [#44](https://github.com/nasrinaiv0/vayad/pull/44) on `codex/apple-reminder-preview`, checkpoint `6ff6f9025b40ffc2dea8ee694f238b0848f745eb` | Work on this draft separately. The draft includes #42 after a base refresh. The account changes remain in #43. Check the [Apple guide](https://github.com/nasrinaiv0/vayad/blob/44d61d9253643d9726faebfc50a7b79b10ee5ddc/docs/vayad/apple-reminders.md). |

**The release requires sign-in before creating or editing any draft.** This supersedes the guest flow from #40. A checkout of main or #44 alone can still show older entry behavior. Public templates remain read-only. Never restore unsigned invoice creation to resolve an integration conflict.

- [Change map](change-map.md) ties requirements, code, failure modes and commits together.
- [Verification guide](verification-2026-12-21.md) records test scope, evidence, failure history and reproducible commands.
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

The last command downloads the objects without switching branches. With GitHub CLI unavailable, inspect the linked PRs and use `git ls-remote origin refs/heads/main refs/pull/43/head refs/pull/44/head`. Set the variables below to the **current** reviewed commit IDs. These defaults reproduce the source checkpoint, including the Apple preview fixes and the #42 baseline.

```sh
mobile=a96e526fd38c02ae93d9e19c8033f62f66ad276b
apple=6ff6f9025b40ffc2dea8ee694f238b0848f745eb
git merge-base --is-ancestor e333bc4167b89808450901cf8360a305b7ac998c "$mobile"
git diff --name-status e333bc4167b89808450901cf8360a305b7ac998c..."$mobile"
git diff --name-status e333bc4167b89808450901cf8360a305b7ac998c..."$apple"
git merge-tree --write-tree "$mobile" "$apple"
```

The final command needs Git 2.38 or later. It computes a tree without moving a branch or changing the working directory. At these revisions the result was `d3f9534505250f94fda60221126a354d48bc3d3d`. Stop on conflicts and review each side. A clean Git result does not verify a SwiftUI build.

## Next work in priority order

| Priority | Action and owner | Evidence needed to close it |
| --- | --- | --- |
| 1 | Codex checks account configuration and provider returns with the authorized identity administrator. | Repeat the public fallback check recorded below. On an approved test build, verify Apple consent, private relay, cancellation, retry, email code, MFA and sign-out. Reopen and use Back after logout. No account content may reappear. |
| 2 | Codex rehearses #43 and #44 together without merging either PR. | Keep #43's Settings links, privacy controls and session checks. Keep #44's external reminder view and remove the superseded inline preview only once. Run the cross-language test, native unit suites and interactive checks. Verify drafts never change when editing a preview. |
| 3 | Codex and a separate reviewer check devices and accessibility. | Record exact revisions, OS, toolchain, screenshots and results for iPhone, iPad, Mac and Android. Test large type, VoiceOver, TalkBack, motion preferences, keyboard, split view, file picker cancellation, app lock and interrupted sessions. |
| 4 | Codex checks operational readiness with the responsible service, legal and release owners. | Rehearse database upgrade and recovery in isolation, test provider revocation and deletion fulfillment, reconcile privacy notices and retention, confirm billing and delivery boundaries, then record explicit approvals separately. |

On 21 December the public `/vayad-auth.json` fallback returned HTTP 404. Native Apple sign-in can use an embedded public client key instead. Inspect [the Apple setup](../../apps/apple/README.md) and [Vite configuration](../../vite.config.ts) before diagnosing a provider error. The HTTP result alone does not identify the cause of an Apple consent failure. Keep the approved account origin pinned. Keep Android on email codes until a native provider return is verified.

## End every work session with a recoverable checkpoint

1. Confirm scope, branch, worktrees, PR base, applicable instructions, permissions and CI triggers. Preserve other contributors' changes. Keep credentials, private notes, account data and device captures out of public Git.
2. Reproduce a defect, fix it and run relevant checks. Update the change record, queue and PR evidence. Distinguish code review, automated tests, real-device results and release approval.
3. Before context or time runs low, stage the intended files, inspect the staged diff and run `git diff --cached --check`. Commit and push to the appropriate existing PR branch without force. Verify the remote PR head and tree. If a publication tool uses different commit metadata, compare trees and record both commit IDs locally.
4. Record failures, pending checks, next action and owner. Confirm the working trees are clean. Keep draft PRs open for review. Merging, production rollout, hosted migrations, sending, payment operations, signing, store publication and new costs require separate authorization.
