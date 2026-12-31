# Vayad remediation · 19 December 2026

Codex owns implementation. Clean base [6814b31](https://github.com/nasrinaiv0/vayad/commit/6814b31a14fa8842a92a5a28f00913c8a940af90), after #34. [Findings](feature-completion-matrix.md) · [Database](database-reconciliation.md) · [Evidence](production-release-evidence.md).

Before implementation, reconciled the owner charter, working memory, handoffs, implementation records, release checklists and runbook. The current account contract and server-verified entitlements supersede historical anonymous calculation instructions. Preserve every migration through the collection plan guard. Keep the eight proposals separate. Do not rerun dedicated login creation. Git deployments remain disabled. No production writes, billing, messages, external AI calls, native signing or release.

First test migration identity, advisor controls, retention through a synthetic restore, then missed collection admission with concurrent workers. Use the existing review queue, no new eligibility window. Inspect auth callback recovery from unmerged 6d73a2a against newer main before reuse. Validate the controlled release checks separately. Preserve interaction and brand contracts. Run pinned synthetic tests, compare schema and smoke evidence, and obtain separate independent review before promotion.

Supabase and Vercel guidance checked against official Data API, RLS, Sessions and Node runtime documentation, PostgreSQL 17 ALTER TABLE and GitHub branch protection. GitHub source review: supabase/agent-skills (MIT), microsoft/playwright-cli (Apache-2.0), trailofbits/skills (CC BY-SA 4.0), vercel-labs/agent-skills (repository license unresolved) updated December 11–17. Additional accessibility/performance results included irfanirsyad/web-quality-skills (MIT). No outside skill code or application dependency imported. Follow WAI dialog guidance, MDN reduced motion and the existing frontend contract.

DB3 (P0) discovered before proposal acceptance. The pending settings SQL replaces the subscription-gated create_workspace entry point when run in the documented post-migration order. Reproduce on the synthetic clean schema, preserve the subscriber wrapper and rerun the existing Free/Premium test after proposal application. Historical numbered SQL remains immutable.

## 19 December · DB1–DB3 checkpoint

Before commit on codex/reconcile-release-safety. Codex extended the SQL preflight and checksum coverage, added quota row identity, corrected the pending Settings proposal and exercised active, revoked, Free and expired access after it. PostgreSQL 17.12 synthetic clean and 019 restore passed, as did the legacy 009 path using the local socket option. 12 unittest cases and immutable SQL checks passed. See [database evidence](database-reconciliation.md) and [open work](feature-completion-matrix.md). No hosted SQL changes, activation, UI change or independent review. Next verify missed-date review, auth recovery and release controls.

Next checkpoint JOB1 and DB4. Require collection reviews for eligible missed dates, preserving exact-day enrollment and older workers. Worker login validation in services/api/database.py currently allows unrelated memberships. Test real private logins on PostgreSQL 17 for least privilege and reject extra memberships without changing hosted grants.

## 19 December · worker checkpoint

Before commit and draft PR, Codex on a6f45884f970ff120ab29805c0daa5da4c57d752. DB4 restricts worker roles, JOB1 routes missed discoveries to existing review holds. Full chain inventory now 36. [Isolated tests](production-release-evidence.md) passed for worker and DB scope. No UI change. Confirm overview holds on devices, independent review, production-volume plans, dedicated monitor, backup rehearsal and approval before any activation. No deployment.

## PRIV1 · post-subscription export before changes

Reconcile the legacy personal export with restrictive subscription policies. The browser uses the bounded RPC while the paged proposal is disabled. Test that cancellation or expiry cannot silently drop the caller's personal items while ordinary cloud reads still stay locked. Reuse existing owner filters, verify active sessions, MFA, row limits, tenant separation and no new client grants. Codex on #35 ccce670, isolated sessions only.

## 19 December · PRIV1 checkpoint before commit

Codex on #35 ccce670. Protect the existing personal download in Settings after subscription enforcement. No UI or payload changes. The original error, scoped privilege change, tests and rollout restrictions are in [database reconciliation](database-reconciliation.md). PostgreSQL 17.12 synthetic 009, 019 and clean checks passed. Require independent review of owner filters and PostgREST cache acceptance before any execution. No activation.

## 28 December · BILL1 sandbox reconciliation

Codex on main `7faf1e19` checked #33 and #38 and the open review and recovery work in #68 and #70. Keep the existing database entitlement and plan API unchanged. Start with synthetic tests of repeated server reads, signed Apple responses, ownership, expiry and revocation. Add a fixed sandbox GET to `services/api/provider_http.py` and reuse the Play assessment contract. Restore must recheck the provider for the signed-in owner, with no local grant or fallback. Run the locked API tests, strict type check and lint. No purchases, hosted requests, new routes, credentials, app builds or production grants.

The four new tests first failed, then passed alongside 51 existing Play cases. Ruff and strict mypy passed. The next change adds signed Apple status reads. No live account, provider or permission was changed.

[PR #71](https://github.com/nasrinaiv0/vayad/pull/71) now adds the [Apple sandbox status check](play-billing-sandbox.md#apple-sandbox-status-and-restore) in `services/api/apple_billing.py`. Codex tested generated certificates, mocked provider replies, owner and product mismatch, signed renewal and grace, revocation, expiry and blocked hosted access. The two renewal cases first failed, then the 33 Apple and 55 Play cases passed, along with Ruff, strict mypy on 176 files and the generated OpenAPI comparison. No dependency, API, migration or app changes. Check the PR for exact-head CI. Sandbox purchases, certificate revocation, native flows and production reconciliation remain open with Codex and the store owner.

## 29 December — Integrated candidate

Codex checked PR #73 at f669b055. The hosted invoice workflow exposed an identifier shared by the restored 009 tenant fixture and the follow-up invoice. A new ID in the mailbox fixture preserves both owners and the database uniqueness check. A local dump, restore and upgrade reproduced the conflict before the change and passed through mailbox, message and manual deletion rehearsals afterwards. The hosted iPad build also found a removed password API in the deletion tests. Use OTP there. The browser success case now waits for the refreshed account status after user verification. A second case holds that reply across expiry and verifies the editor locks until the reply arrives.

The owner requires store-only cancellation and refund requests. See [the implementation register](claude-completion-record.md) and [release checklist](publishing-checklist.md). Local evidence includes 1,888 API tests, 189 repository tests with one additional skip, strict Python typing, Ruff, the store file validator, web compilation, Android tests and Swift syntax checks. Recheck exact-head hosted jobs, especially both Apple simulators. Vercel still serves 7faf1e19. Its public status reported AI setup available, preview automation, live payments and email off. Public support, terms, privacy and deletion URLs returned 200, while /owner returned 404 on that older release. The Supabase migration list ends at follow_up_invoice. No hosted writes or production transactions.

## 29 December — Review access and scheduled cleanup

Codex continued #73 from 58a8ee76. Hold the entire release for paid verification. Keep the owner’s dedicated review identity on the ordinary sign-in path. The prior release runbook's password instructions are superseded. See [review access](store-review-access.md), [store billing tests](play-billing-sandbox.md#release-acceptance-record--29-december-2026) and [publishing checklist](publishing-checklist.md). The asset checker now reports its scope separately from approval to submit.

The PostgreSQL console test expects an empty audit history. A restored database used first for the deletion rehearsal correctly contained an account deletion, so the test was rerun on a fresh complete migration chain without clearing history. The owner, releases, subscription, account recovery and due-deletion suites passed there. New owner grant and external plan checks also passed on the restored database. A repeated local 009 dump and upgrade exercised the timer under a dedicated restricted role with fake Apple, Google and Telegram responses and proved backoff and replay protection. No timer activation or live erasure.

Local checks included 1,890 API tests, 189 repository tests with one skip, Ruff, strict typing including the worker rehearsal, a production web build and 80 Chromium cases for the owner console, device limits and sharing. The initial two source-classification regressions each showed an unexpected Add access control. All 24 console cases passed after the change, including both regressions. Confirm the current GitHub checks before release. The current live /owner route is unavailable. Credentials, migration approvals, an independent store sign-in path and the full purchase matrix remain outstanding.

## 29 December 2026 · Reconcile the deployed release and prepare store testing

Codex checked draft [PR 73](https://github.com/nasrinaiv0/vayad/pull/73) at d165a96b. The owner clarified that store checkout still needs test builds. Keep commercial distribution on hold. No reviewed store build number accompanies the reported sign-in or compliance checks. The live alias was 7faf1e19 and /owner returned 404. Hosted metadata ended at follow_up_invoice, with recovery and release management objects absent. No production mutation was attempted.

Reproduced two React roots mounting together from the packaged owner module. The shared bundle and entry guards now keep them separate. Two CSP cases and direct loads of home and both owner paths succeeded with the production bundle in local Chromium, WebKit and Firefox. The anonymous release check now matches built pages to the full API revision. Fresh and upgraded PostgreSQL 17.12 fixtures passed both prerequisite sections. The recovery-only fixture failed as expected. See [publishing status](publishing-checklist.md) for outstanding work.

The iPad job on d165a96b caught two stale assertions. Codex updated the locked-account test to require the complete OTP sequence and the offline test to require each policy's own pinned version, including deletion. Swift 6.2.3 parsing and comparison with the canonical JSON passed. Check both Xcode jobs on the replacement commit.

## 29 December 2026 · Test checkout service

Codex continued df3e5c84 on PR 73. The owner needs checkout in the test builds before paid acceptance. The [setup and handoff](store-test-builds.md) describe the isolated test identities, product defaults and private settings. A new signed-in catalog and verification API reuses the existing store verifiers. It checks a real application ID and only accepts test transactions. The server rereads Play after acknowledging an eligible order. No entitlement writes. The first catalog test reproduced HTTP 404. The next failure reproduced the missing Play acknowledgment path. All 155 focused checks and 1,946 API tests then passed with simulated stores. Ruff, strict Python checks on 180 files and generated client typing passed. Native purchase UI, store setup and signed evidence remain to follow.

## 29 December 2026 · Logout and switching on Apple, Android and web

Codex continued 5f25e330 on PR 73. An old device association survived a successful logout on both platforms. Explicit logout now removes the active association and its local records. Use another account signs out and asks for a new sign-in. Free replaces its single place. Premium can keep up to three anonymous places. Expiry and rejected logins keep the preceding invoice locked. An empty device can recover from a previous clean logout. The Android vault fixture tested provider return, a restart, replacement with an email code and a second restart. Four selected Swift session cases passed with Linux storage and networking fixtures, plus the type check and 190 repository tests with one skip. The six-login Premium scenario passed five repeated checks and another run with the remaining slot assertions. Two cold browser starts exceeded five seconds under tracing. Recheck the provider tests with a wait for the loaded form and run the simulator and phone matrix.

## 29 December 2026 · Apple product page and protected account recovery

Codex continued 9a10c7f4 after an Apple rejection on another product. The English listing now includes the standard app license, Vayad terms and privacy. The iOS and Mac Plans page links to all three. Local tests include a second locale missing its license. A read-only inspection checks the exact remote app and version and all returned language records, with a separate anonymous page check. The [Apple handoff](apple-review.md) explains which checks still need a private environment. All 71 focused repository tests and the local store checker passed. Apple and the four Vayad public pages returned the expected titles over HTTPS. No App Store Connect credentials were available here.

## 29 December 2026 · Protect work across sign-in changes

Android and web now tie logout to the outgoing identity and clean up once. A late browser response, a changed plan or a failed secure-storage read cannot authorize removal of someone else’s work. A Premium account that returns on Free retains its own work. Device credentials stay behind the native vault. All 34 targeted browser cases passed against isolated synthetic users.

## 29 December 2026 · Native store test clients and disclosures

Added StoreKit 2 product checks, sandbox purchase, restore, verification and finish, gated by Vayad account and TestFlight receipt. Included the Android Play Billing bridge and account checks. The Android plan screen integration follows separately. Added purchase history to the privacy manifest and store handoff. No public checkout or release action.

## 29 December 2026 · Add another account without losing the current sign-in

Replaced the immediate switch action with Add another account and Back on web, Android and Apple. The second login uses the regular passwordless methods and its own MFA. The current login and work stay available through cancellation, plan errors, an accidental repeat login and a refused fourth Premium account. Confirming names any device records about to be lost. A Free login replaces its single association. Premium can remember up to three anonymous associations. No saved credential chooser, password or alternate entry was added.

## 29 December 2026 · Abandoned sign-ins, Apple deletion and Play test checkout

Codex continued #73 from 84a9ff7d. Delayed OTP tests reproduced an abandoned second login on Apple and web. Account cancellation now revokes that login when it arrives. The active account stays open. Android and web use an isolated SDK for each attempt. Account recovery tests now cover both an empty device and another person’s locked invoice. Screenshot tests finish each synthetic Apple workspace and erase only its own files, including the reminder plan. The six-login limit test has a longer budget. Device protection is unchanged.

The Apple deletion screen can take an optional one-time Sign in with Apple approval and tie it to the scheduled request before remote logout. It retains restricted retry. The Android Plans page uses Play prices, license tester confirmation, server checks and recovery through the existing test-only routes. See apple-review.md, store-test-builds.md and publishing-checklist.md. Keep sales, migrations, deployment and store submission on hold. No external account was used.

## 29 December 2026 · Make the native account action visible at first open

Codex reviewed the 84a9ff7d iPhone simulator capture. The previous Add another account row appeared more than 550 points down a sheet that opens at half height. AccountViews now places the action under the signed-in identity, shows the device limit and uses the large detent with accessibility text sizes. InnerPage, WelcomeView, SetupParts and the account sign-in use one Back toolbar item without the shared glass background on supported Apple systems. Keep the five-item navigation unchanged. See the updated handoff in codex-handoff.md for #73, including the test and production boundaries.

## 29 December 2026 · Returning accounts keep the avatar reachable

Codex traced the Premium switch timeout on bf8cd053 to a hidden keyboard shortcut. On return to an account that had finished setup, the sign-in form and its controls disappeared. Automatic focus recovery selected Skip to content at the top of the new workspace and placed it over the avatar. Two traced six-login attempts showed the link intercepting the account button. Three fresh returning sign-ins reproduced the same focus transfer. The new focused browser regression failed before the fix. Automatic recovery now goes straight to the main content when it would otherwise choose the skip link. Explicit keyboard use still exposes the shortcut. The regression, three-spot switch, keyboard skip and six focus tests passed together in Chromium. TypeScript passed. Confirm the identity after switching back before testing logout. Four repeats under load passed all 12 checks. Chromium, Firefox and WebKit passed all 15 sign-in, cancellation and account limit checks. The web build and 201 repository tests passed. No changes to device limits or authentication.

## 29 December 2026 · Isolate Premium and Free invoice screenshots

Codex reviewed the iPhone run for bf8cd053. The account sheet, Back, late login, switching and WorkWorld tests passed. Three InvoiceScreensTests failures were at the same handoff. The paid draft still owned a file when the Free fixture resumed. Both used the shared simulator directory. The production lock correctly blocked access. A scoped helper now ends each synthetic draft, chat and plan before the next account starts. WorkWorld shares that owner-scoped cleanup. The new case flushes a paid invoice and requires an empty directory and a blank Free draft under a different owner. No app storage or session rule changed. Checked all 46 invoice screenshot names against the export allowlist, parsed both Apple targets and reproduced the old failure by omitting cleanup in a Linux Swift harness. The new test passed with cleanup. The harness drops the test routing header on Linux, so a prior fixture’s pending sign-outs reached the next test in a combined run. All 49 portable checks passed individually in fresh processes. Hosted iPhone and iPad results for the combined change remain required.

## 29 December 2026 · Keep nested invoice screen helpers on the Apple main actor

Codex traced the iPad build error on 2b7b4758 to local view functions inside the new withAccount callbacks. Swift treated the send helper as nonisolated, even though the outer callback runs on the main actor. Type checking its exact body with small local types reproduced the initializer, handOver and exportPermit errors. All six nested view helpers now declare @MainActor. The extracted send helper passed Swift 5 and Swift 6 type checking with warnings as errors. Both target trees parsed and all 201 repository tests passed with JDK 21. The Android emulator and both 66-case browser runs passed on the preceding revision. Repeat hosted Xcode verification on this commit. No app, privacy, permission or release changes.

## 30 December 2026 · Release follow-through from 29c43c2a

Codex owns PR #73 against main 7faf1e19. Work in order through production purchase verification and durable account delivery, safe invoice delivery and payment acceptance, Apple and Android appearance and support boundaries, then full integration checks. New private database state must preserve existing grants, reject cross-account purchases, serialize refreshes and expire access safely. Use generated receipts, isolated PostgreSQL fresh and upgrade fixtures, provider doubles, browser checks, Android local packaging and the Apple simulator workflow. Keep all new runtime switches closed. No approval to spend money, send real messages, migrate production, merge, sign or submit is inferred.

## 30 December 2026 · Optional coarse weather and plan-aware help

Codex integrated the mobile agents’ work on PR #73. Apple and Android now request approximate foreground location only after someone enables Local weather in Appearance. The clients round on the device, keep the forecast in memory, respect reduced motion and clear it after account changes. Public pages cannot call Android’s location bridge. The Help Center preserves privacy, billing, access and issue reporting for everyone. Personalized email support requires Premium. Versioned privacy and deletion documents explain the MET Norway transfer. See [Apple weather](apple-weather.md) and [store disclosures](../../store/README.md).

The review covered 23 portable Swift tests, both Apple syntax targets, 39 settings and release checks, 29 JVM checks, 12 settings API checks and the seven Android weather browser cases. Inspected Chromium captures of rain on a small dark phone and a wider light layout and both support states at 320 pixels. A repository icon test timed out under parallel load then passed in the eight-test Apple base rerun. One unrelated malformed schedule case is being rerun. The separate pending database and checkout work requires fresh verification. No live location, real device or signed store test was run.

## 30 December 2026 · Protect subscription access and reminder delivery

Codex integrated the production store verifier and personal reminder safeguards on the candidate after f5758f06. The four unapplied migrations and operator controls are in [subscription rollout and recovery](store-lifecycle.md). Checkout, verification and external delivery remain off by default. Apple and Play notifications require provider authentication and a fresh status read. Restore, renewal, expiry and revocation use the same private ledger. The server commits Play access before acknowledgment and can retry an interrupted response. No store token enters an account download. A separate account lock now serializes the final reminder check with payment entry and removal. STOP, recipient refusal, changed dates and ambiguous provider results have explicit handling. See [delivery acceptance](delivery-acceptance.md).

On isolated PostgreSQL 17.12 the complete 69-migration chain, restored upgrade and a restricted-login receipt rehearsal passed. A seeded 67-migration restore kept all plans and steps and held the ambiguous outcome. The full API suite passed 2,029 cases with three warnings. Ruff and strict Python checks passed across the API and both rehearsal tools. The dependency audit used the existing approved Pillow exception. Production still reported 7faf1e19 and the migration list ended at follow_up_invoice. No production data was changed, no provider was charged and no live mail was sent.

## 30 December 2026 · Tie store purchases to the active login and keep restore available

Codex integrated StoreKit and Play Billing with the verified catalog from 53aebef1. TestFlight and commercial products stay separate. Both clients recheck price, plan, account and server access. Closing sales preserves restore. The Play listener now belongs to the authenticated device gate. A Free to Premium change remounts the profile and checks device capacity without starting another store lookup. The Apple policy substitutions keep store disclosures relevant to this platform. The Android npm audit on f5758f06 identified two affected dependencies. The lock now resolves tar 8.2.3 and minimatch 11.0.31, with a clean reinstall and zero reported advisories.

Local verification includes a production web build, TypeScript, reproducible generated files, 18 Play and 13 follow-up browser cases, phone and foldable checkout inspection, 32 JVM tests, a debug APK and an unsigned AAB. Swift parsed for iOS and macOS. The portable StoreKit harness used stand-ins for Apple services and passed 42 cases. The store asset check passed. The repository suite passed all 201 checks. These results do not authorize public sales or submission.

## 30 December 2026 · Expiry recovery and packaged mobile checks

An expired Premium receipt left a restore-only catalog on iPhone and could start a second Play restore on Android. The signed-in checkout now reloads the catalog and localized offers on downgrade without repeating the purchase or restoring again. Pending purchases, account changes and paused sales retain their safeguards. Both expiry regressions failed before the fix. All 44 portable Swift cases and 75 Apple repository checks passed. The Android bridge passed 20 Play cases with simulated receipts.

## 30 December 2026 · One settled charge per checkout

A new payment identifier on an already settled checkout changed balances in the isolated PostgreSQL rehearsal. The private function now records the first charge atomically and sends a second charge to review without another credit, cancellation or allocation. Replaying changed event facts cannot replace the original evidence. The reference ledger rejects ambiguous JSON, records conflicts without raw identifiers and prevents old pending and failed reports from reopening a hold. No process here issues refunds or takes money.

## 30 December 2026 · Subscription descriptions for store review

Prepared separate English App Store and Play descriptions, subscription product fields and a submission guide under store/paid-review. The default public gallery and Free listing stay unchanged. Both descriptions identify the optional subscription, monthly and annual periods, renewal, cancellation and provider refunds. The Apple description includes the full standard license URL. Missing disclosures, pricing claims and invalid field lengths fail the new tests.

## 31 December 2026 · Verify service access before enabling mail, deletion and billing

Codex implemented and reviewed the server and operator changes. Personal mailbox requests verify the session and role before any private call. Mailbox and follow-up connections require the intended user and a supported direct or pooler address. Invalid or duplicate mail credential versions and malformed Apple revocation keys leave the feature unavailable. The server template now lists separate settings and defaults activation switches to off. The [service access guide](release-access.md) documents the catalog report and the one-service provisioning script.

Two access regressions and nine key configuration regressions failed before the fixes. All 2,060 API tests passed with three warnings, as did 205 repository checks, Ruff, type checks across 191 files, store checks and the migration manifest. Disposable PostgreSQL runs exercised scoped and excessive permissions, refusal of unknown or repeated services, credential mismatch, mailbox connection and renewal, one delivery, uncertain results, follow-up and disconnect. The read-only hosted report found only recurring access scoped among the five selected services. No hosted changes, provider calls or signed releases were made.

## 31 December 2026 · Update API and Android build dependencies after new advisories

Codex traced the two failed GitHub audits on 42c8e428 to build dependencies. Updated Redocly OpenAPI Core to 1.34.25 with js-yaml 4.3.3, and Capacitor's rimraf to 6.1.7 with glob 15.0.20. Public dependencies and runtime source are unchanged. Fresh npm installs for both lockfiles report zero advisories at the low threshold. The generated API client contract stayed byte-for-byte unchanged. TypeScript, branding reconstruction, all 13 pose tracks and a production web build passed in an isolated checkout. Recheck Android packaging and GitHub Actions at the patched commit.

## 31 December 2026 · Keep the handoff current and surface blocked deletion polls

Codex reviewed the repository handoffs against PR #73 at a13cc917. [HANDOFF.md](../../HANDOFF.md) is the current starting point. Update it in the same checkpoint as each change, including documentation-only edits. The engineering brief, next-agent guide, implementation queue, Claude records and root guidance now direct agents there. The previous two-migration guidance is historical. The current four migrations remain unchanged.

The read-only hosted check found one schema that prevents all erasure, the deletion report installed and the scheduled function absent. A failing disposable PostgreSQL regression confirmed a blocked worker could renew the readiness timestamp. The worker now checks for a matching backup schema before invoking the claim function. A blocked poll returns 503 without renewing readiness. A healthy idle poll returns 200. Rehearsed an empty queue, a due request, similar names, unchanged heartbeat, rollback, deadline, provider outage, retry and replay. All nine endpoint and lease tests passed. Ruff, type checks over 190 files and the immutable migration checks passed. Resolve the retained copy only under separate authorization after verifying recovery and retention. The hosted environment was read-only.
