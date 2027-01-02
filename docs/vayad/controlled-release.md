# Controlled release

Updated 25 December 2026. Codex implementation. Review is specific to each candidate. For the native builds, follow the [mobile acceptance checklist](native-acceptance.md). These checks do not promote a deployment. Since 24 December 2026 a merge to `main` deploys to production by itself. The verified production alias is dpl_BrosWeETfhfVnrrvGevZZ24AY89U (5b6e2de50e5d84ac02351dccd786f0e034e3ec79), released on 23 December 2026 with the owner's approval. The one before it was dpl_3cgJJwqfzssP4ne9GKQM8rGtax9G (727c0d0131331de49aba4d213efa556622267bfc). Re-resolve it immediately before any release. No activation is authorized by a READY build or a successful smoke test.

## How a merge goes live

`vercel.json` sets `git.deploymentEnabled` to `{"**": false, "main": true}`. Vercel builds every push to `main` for production. Other branches never build. `test_recurring_runtime.py` fails if either half changes.

1. Get every check green on the exact commit. Tell the owner about any that did not pass or did not run, and what customers will see. The owner's yes covers the merge and the release.
2. Apply the pull request's new files in `supabase/migrations/` to the live database, in order, before merging. They must also work with the version that is live now, because it keeps running until the new one is ready. If one cannot, split it into two releases.
3. Set any new Vercel variables before merging. They only take effect in the next deployment.
4. Merge the exact commit that was checked. Note the live deployment first: it is the way back.
5. Wait for the deployment of the merge commit to be ready, then run `python tools/release_check.py production vayad.nasrinai.com <commit>` from a clean checkout of `main`, open the site and look at the runtime errors.

If the build fails, the previous version stays live. If the new version is faulty, use Vercel's rollback to the noted deployment, unless the release notes say that it can't read what the new one saved. Then correct forward. #59 is such a release once somebody has saved an invoice with a title of their own. Vercel stops giving new `main` deployments the live domain after a rollback, until someone promotes one.

## Checking a reviewer build

- Follow [store review access](store-review-access.md). Keep normal sign-in and provide a dedicated account through the private review fields. The owner grants complimentary Premium through the MFA console. Resolve repeatable access for each store, especially Google Play’s requirement for reusable login without one-time codes.
- On a clean install verify the Standard PDF, Premium designs, sharing, logout and a second sign-in. Confirm Back cannot return to private data. Repeat on every supported device family. Keep the entire release on hold until paid features and store billing pass with separate purchase accounts.
- Check both public capability reports. The release profile requires `message_apps` to be an empty list. Missing values, other types and enabled messaging channels stop the check. Any change to live delivery requires an approved release profile and separate verification.

## Releasing real invoices

The release that calls an invoice an invoice has one database update of its own, `20261226010000_real_invoices.sql`. Apply `20261226011000_daily_run_for_everyone.sql` right after it, before the daily job runs at 17:00 UTC: without it one account's number can stop the repeating invoices of everyone. `20261226012000_paid_and_archived_invoices.sql` can go with them: older versions of the apps answer its refusal with "Check the details, the prices and the items, then save again." So can `20261226013000_reminders_wait_while_leaving.sql`, which makes "Reminders and recurring invoices pause now" true for the reminders a person sends themselves. Every step waits for the owner's yes.

1. Apply it before the merge, after the updates with lower numbers. The version that is live now keeps working. The only change people of that version can meet is that a number they used before is refused, with its general message.
2. Merge, then check the deployment as above. Save two invoices with a test account: the second gets the next number by itself, and typing the first one's number again is refused with "This invoice number is already used. Choose another one."
3. Open an invoice that was saved before the update. Its amounts, number and design must be the same, and the page now says "Invoice".

To go back, return to the noted deployment and leave the update in place.

## Releasing privacy requests and account deletion

Each step changes the live system, so each waits for the owner's yes.

1. Before the merge, apply every new file in `supabase/migrations/`, in the order of their numbers. The version that is live now keeps working with `20261225110000_privacy_cases.sql`. The new version needs that file: without it, people and the console can't read the requests.
2. Run the [read-only check](../../supabase/operations/draft-release-check.sql). Every column must be true.
3. Merge, then check the deployment as above.
4. Run the [catalog-only deletion preflight](release-access.md#check-account-deletion-separately) before activating account removal. Any matching backup schema prevents deletion. Review retention obligations and verify a separate restorable backup first. Retiring a retained copy needs its own explicit approval. Never rename a copy to bypass the guard.
5. Create the login for deletions and [rehearse one with a test account](production-runbook.md#delete-an-account). Do this before the first real request is due. A request is due 30 days after it arrives.
6. Apply the [proposed updates](../../supabase/proposals/README.md) one at a time. That page says what each needs, how to check it and how to go back.

To go back after step 3, return to the noted deployment and leave the migrations in place. An account that was deleted can't be brought back.

## Source and environment

1. [Repository administrator](https://github.com/nasrinaiv0/vayad/settings/branches) should review [the exact proposed protection body](main-protection.json) for PUT /repos/nasrinaiv0/vayad/branches/main/protection. Reinspect protections and rulesets before applying. Preserve stricter rules. The four unconditional job names and GitHub Actions app 15368 were verified against #35. Require isolated-forward separately for matching path changes. Adding a path-filtered check as globally required would strand unrelated PRs. Require current main, all relevant successful checks and the owner's approval. No second reviewer is required. Never reuse approvals for a different commit.
2. Use a new clean checkout of approved main and record the full SHA. Check .node-version and .python-version, npm ci --ignore-scripts --no-audit --no-fund, uv sync --locked --python 3.14.4, npm run build, all Actions suites, signed-off DB evidence and generated contract diff. Hash and retain artifacts against the revision. CI pins 24.23.0, while Vercel project default 26.x is overridden by [engines.node 24.x](https://vercel.com/docs/functions/runtimes/node-js/node-js-versions). Verify the actual patch in the build log and record it. Do not claim byte reproducibility across those builds. Verify the system variable VERCEL_GIT_COMMIT_SHA matches the deployment metadata. Missing provenance fails the smoke test.
3. On the target DB run [read-only compatibility SQL](../../supabase/operations/draft-release-check.sql) in a read-only transaction. All four columns must be true. On December 19 identity/export grants, protected storage, RLS guard and paid access isolation all failed on the hosted project and the synthetic 019 baseline. The missing access RPC and paid tables explain several checks. The export function exists. All four passed against both isolated PostgreSQL 17.12 clean and restored 019 candidates with #35. This is structural evidence only. Reconcile all checksums, grants, policy bodies, affected accounts, backup integrity, restoration and accounting invariants. Test authenticated access using two synthetic tenants, Free export and subscription expiry. The old RPC only supports personal Free fallback. Treat absent tables as blockers. Require separate approval for hosted SQL.
4. Use [Vercel](https://vercel.com/nasrinai-inc/vayad/deployments) only after separate approval. Prepare an isolated preview on the exact verified commit with sandbox-only resources and no customer access. Confirm the immutable URL, project, owner, Git SHA and deployment ID via the control plane. Run the following from the clean checkout with the verified values. A protected preview may require an approved authenticated runner. The tool rejects redirects, never sends credentials and never bypasses protection.

```sh
python tools/release_check.py preview "$PREVIEW_HOST" "$APPROVED_SHA"
```

The script verifies remote main over HTTPS before and after checking health, capabilities and settings. All three responses must independently identify the same commit, return JSON without caching and match the settings in `tools/release_check.py`. In production, saved invoices are on (`complete_drafts_configured`) and email, mailboxes and follow-ups are off. In a preview, saved invoices are off as well. The check, its file names and the answer `draft-only` keep their older names. The expected public AI flag is true. This does not test inference or authorize usage. A flag change needs a separate reviewed profile. Verify the built web entry, auth callback, saving an invoice and provider health independently. The current preview configuration is insufficient for account acceptance.

5. Require explicit owner promotion approval tied to the commit, deployment, production scopes and recorded recovery deployment. Reverify main has not moved, checks are current and the DB baseline is compatible. Never promote preview secrets or sandbox resources into production. After an approved production deployment re-resolve the alias and revision, then run the production check immediately and observe error rates, auth failures, cron runs and queue health.

```sh
python tools/release_check.py production vayad.nasrinai.com "$APPROVED_SHA"
```

## Recovery

On failure suspend affected operations and new admissions, retain logs without customer content and reconcile in-flight or unknown outcomes. Compare the previous deployment's client, DB and environment contracts before an authorized rollback. Restore the confirmed previous alias only if compatible and approved. Otherwise hold the release and forward-correct. Never revert a ledger or restore over later writes. Verify the recovered revision in Vercel, public endpoints and authenticated synthetic canaries. An older deployment may lack revision headers. Record that as incomplete evidence, never override the new gate. See [incident and backup procedures](production-runbook.md).

## Provenance and export regression checks

The smoke tool reads the public GitHub main ref from a fixed api.github.com endpoint with no redirects or credentials. It checks the exact provider IDs, types and disabled capability schema. A duplicate property, unknown provider capability, GitHub rate limit, non-JSON reply or network failure blocks the check.

After PR 35 has been applied in both disposable databases, run the following as the isolated database owner. Each test transaction rolls back. Never run mutation fixtures on a hosted project.

```sh
bash supabase/tests/draft-release-check.sh vayad_cx13_clean
bash supabase/tests/draft-release-check.sh vayad_snapshot_rehearsal
```

These regressions verify the public RPC and private implementation, search path, schema usage and unexpected grants. A hosted preflight is restricted to the read-only query in supabase/operations/draft-release-check.sql. Reconcile any provider-default grants with the database owner.
