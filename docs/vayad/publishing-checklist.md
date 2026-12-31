# Vayad publishing checklist

**31 December 2026 · Codex · Release on hold**

**Hold the entire release until paid features and store billing are verified.** [Draft PR #73](https://github.com/nasrinaiv0/vayad/pull/73) combines eight workstreams on main 7faf1e19. Checked items indicate implementation or a specific test. Production activation, signing and store submission still require approval.

## 1. Account access and sign-in

- [x] Require sign-in for templates, invoices and workspace routes. Preserve public policies, help and deletion instructions. Remove guest access, special reviewer entry and account passwords. Keep device passcode unlock.
- [x] Support Apple, Google and email codes. Test Android external-browser callbacks, one-time verifier handling, cancellation and logout with synthetic identities. Add Apple code entry, AutoFill, paste and a branded email template.
- [x] Check public hosted sign-in settings. Apple, Google and email are enabled and anonymous sign-in is off. Both OAuth requests reached the expected providers with the Android return address requested. Checks stopped before sign-in.
- [x] Release the current device place on logout. Restore access after an older clean logout. Distinguish Free replacement, Premium switching, a full device and an expired session in automated tests.
- [x] Protect an expired session’s local work on an attempted account change, including when the new user has Premium. Recheck after a secure storage failure and on downgrade.
- [x] Open Add another account straight from Your account. Back, cancellation and failed verification preserve the current login. Check the new identity, MFA, plan and capacity before asking to switch.
- [x] Revoke a second login that finishes after Back. Test that the original identity, invoice and account slot remain unchanged. Check both clean recovery and recovery with another account’s locked invoice.
- [x] Restore focus to the main content after returning sign-in. Verify that the account button remains tappable, keyboard navigation works and the correct identity appears before logout.
- [ ] Verify hosted Google and Apple clients, final callback allowlist, SMTP and actual delivery of the branded email. Check OTP on a fresh install and an upgrade. Revoke sign-in, log out, press Back and confirm no private content returns.
- [ ] The owner will create a dedicated ordinary account and grant Premium through the MFA console. Verify [repeatable review access](store-review-access.md) on both stores. [Google Play](https://support.google.com/googleplay/android-developer/answer/15748846) requires reusable access without one-time codes.

## 2. Owner console and plan management

- [x] Protect /owner with an existing account, fresh MFA and server-side authorization. Search accounts, review Premium dates and expiry counts, add or end complimentary access and protect external entitlements.
- [x] Manage AI switches, moderation, privacy queues, history and service status. Preview, publish and withdraw plain-text notices for all compatible versions or one version of Web, Android, iPhone, iPad or Mac.
- [x] Test a single ordinary session before, during and after an owner grant. Verify Free → Premium → Free without console privileges. Protect external plans and hide editing when the billing source is unclear.
- [ ] Provision the verified owner through the approved database process. Enroll MFA, check recovery, revocation and audit history. Confirm target app versions on each platform. Notices cannot upgrade installed apps or change billing.

## 3. Account deletion and recovery

- [x] Implement a 30-day recovery window, explicit reactivation, suspended-session restrictions, owner lockout, and a leased cleanup worker. Test fresh installations with disposable PostgreSQL users.
- [x] Dump and restore a synthetic baseline on PostgreSQL 17.12. Replay the upgrade, verify tenant isolation, simulate mailbox delivery and run manual erasure with provider failures and a retry.
- [x] Schedule the authenticated cleanup poll every 15 minutes in the candidate. Default it off. Rehearse the deadline, outage, backoff, retry, erasure and duplicate poll on a restored synthetic database.
- [x] Offer Apple authorization when scheduling deletion and on the restricted return screen. Only a confirmed deletion request can use the short-lived authorization. Skipping or failing this step does not block deletion.
- [x] Add a read-only [service access report and setup guide](release-access.md). Test scoped login setup, invalid configuration, incorrect memberships and a second provisioning attempt on disposable PostgreSQL.
- [x] Prevent the deletion worker from reporting a healthy poll while a retained database copy blocks every erasure. Test the [read-only preflight](release-access.md#check-account-deletion-separately), blocked and healthy polls, provider retry and replay in disposable PostgreSQL.
- [ ] Resolve the one retained copy found by the hosted preflight. Review holds and verify an independent recovery point. Obtain specific authorization before retiring any copy. Confirm zero blockers and both routines installed before worker activation.
- [ ] Verify a current hosted backup and an approved recovery plan before the live upgrade. Apply account recovery before owner releases. Configure worker credentials, verify the deployed schedule, heartbeat and alerts. Verify provider revocation, data deletion, holds, shared records and backup retention end to end before enabling requests.

## 4. Subscriptions and paid features

- [x] Test Apple and Google sandbox verification with synthetic receipts and provider responses. Keep complimentary grants separate from purchases. A grant cannot validate checkout.
- [x] Direct subscription management, cancellation and refund requests to the store on the receipt. Web and Android show official Apple and Google Play destinations. The Apple app opens Apple subscription settings and Report a Problem. Account deletion never cancels a store subscription. The console protects external plans and can only change complimentary grants.
- [x] Add authenticated [test catalog and verification routes](store-test-builds.md). Check Apple transaction identity, Play license-test status, acknowledgment and restore with synthetic data. No live grant.
- [x] Add the StoreKit 2 sandbox client and Google Play Billing bridge with account checks. Verify the core purchase state machines against synthetic test data. Signed builds remain untested.
- [x] Show localized Play prices for approved test accounts in the installed app. Require license tester confirmation. Test cancellation, changed prices, pending orders, recovery, verification failure, wrong account and restore against a simulated Play bridge. Web and unapproved accounts keep the preview.
- [x] Add the [commercial verification path](store-lifecycle.md) behind independent switches. Exercise account binding, signed notices, fresh provider status, duplicate and late events, linked purchases, retry after an acknowledgment failure, cancellation, grace, expiry and revocation with synthetic records. Keep new sales off by default.
- [x] Verify private store records and account data exports on PostgreSQL. Rehearse both fresh and restored installations, account erasure, protected grants, replacement purchases and competing claims under a restricted login.
- [x] Wire native subscription confirmation to the signed-in account and a fresh server check. Test that pausing new sales leaves restore available. Check the initial Play lookup and a single verification per user restore across a Free to Premium change.
- [x] Refresh offers after expiry without another restore or a new purchase. Recheck Android Back, the plane’s flight and public template links in a minified build. Keep the production fixture outside the release directory.
- [ ] Configure monthly and annual products, localized prices and terms. Verify checkout, restore, server verification, Apple completion and Play acknowledgment in signed store builds. Verify deployed renewal notifications, acknowledgment and reconciliation after an outage. Check cancellation through the paid period and immediate revocation where required. Apple and Google handle store refunds and cancellations. Test Free limits, one versus three accounts, upgrades, expiry, offline access and cross-device recovery. Use TestFlight and the Play internal track for checkout tests. Keep public sales off until the [store test matrix](play-billing-sandbox.md#release-acceptance-record--29-december-2026) passes.

## 5. Invoice automation and AI

- [x] Recheck the saved invoice and outstanding balance before claiming a reminder. Keep missing or stale records from sending. Exercise mock mail, duplicate send prevention, payment holds, consent and a simulated AI answer.
- [x] Rehearse [reminder delivery](delivery-acceptance.md) with two database connections and simulated providers. Check concurrent payment recording and removal, partial balances, off-thread STOP, held recipients, date changes, credential replacement, retry limits and lost delivery responses.
- [ ] Test payment changes during delivery, retries, bounces, consent withdrawal and real provider responses in an authorized environment. Verify Android AI with the live service. Confirm group and recurring schedules, time zones, cancellation and history. Keep external messaging off pending acceptance.

## 6. Payments

- [x] Add a read-only sandbox balance link and payment checks. No live payment processing.
- [x] Validate signed synthetic events and independent inquiries. Keep a second charge on one checkout out of the balance, preserve earlier refunds and ignore stale payment attempts. Verify concurrency, held credit and reminder stops in an [isolated rehearsal](group-invoice-collection.md#isolated-settlement).
- [ ] Verify signed provider events, replay protection, ledger reconciliation, link expiry and revocation, disputes, refunds and failure recovery before enabling real collections.

## 7. Mobile layout and release

- [x] Adapt Android to a separating hinge, remove dark dock shadows and page zoom, correct AI consent controls, fit automation add buttons and keep the composer visible in a short window. Adapt Apple navigation and insets for iPhone Duo. Start the introduction with narration and music, remove the player buttons and keep gesture, keyboard and accessibility controls.
- [x] Integrate the sign-in, MFA and recovery changes. Pass the local build, synthetic browser and database checks below.
- [x] Scope each invoice screenshot account to one session. Close only that synthetic owner’s files before starting Free. Keep the cross-account device lock active.
- [x] Add opt-in approximate weather on Apple, Android and web. Test fallback, account changes and reduced motion. Restrict personalized support to Premium and keep account, billing, privacy and problem reporting open.
- [x] Pass the combined [invoice and browser](https://github.com/nasrinaiv0/vayad/actions/runs/52836420553) and [mobile](https://github.com/nasrinaiv0/vayad/actions/runs/52836420571) suites at `5db425c2`, plus isolated migration, branding and Apple reminder checks. Recheck each new head before release.
- [x] Clear the web and Android build advisories reported on 42c8e428. Verify fresh installs, regenerated API types, branding and web packaging. Re-run dependency checks before signing.
- [ ] Test on physical iPhone Duo, iPhone, iPad, Mac, Android phone and foldable devices. Fold and rotate with an invoice, keyboard, sheet, and unsent message open. Check safe areas, large text, TalkBack, VoiceOver, offline behavior, low memory and installation over an existing app. On first launch and replay, check both audio tracks, Silent Mode, blocked sound, interruptions, narrated stills, pause, skip and the return to sign-in.
- [x] Include the standard Apple EULA, privacy policy and service terms in the local description and Plans. Check [all five public documents](apple-review.md) by title and status.
- [x] Prepare [Premium submission copy](../../store/paid-review/README.md) and validate the English descriptions, Apple license, product labels and Play benefit lengths separately from the existing Free listing.
- [ ] Verify every saved product description, support URL and Privacy Policy URL against the exact App Store Connect version. Repeat on a signed device.
- [ ] Refresh store assets for Premium. Verify provider agreements, privacy and data-safety disclosures, support and deletion URLs, terms, review access, build numbers and signing. Approve migration and release separately. A main merge deploys Vercel and can start a signed TestFlight upload and Android AAB build. Store submission is a separate decision.

## Release evidence by version

The owner reported passing device sign-in, service and reviewer checks without a matching build identifier. Repeat them on the candidate. The owner clarified that checkout still needs test builds. The [TestFlight upload of 110.1](https://github.com/nasrinaiv0/vayad/actions/runs/52190054205) and [Android bundle 109](https://github.com/nasrinaiv0/vayad/actions/runs/52174035009) predate checkout. Building a bundle does not prove Google accepted it.

The candidate now separates the production owner and invoice app modules. Local builds opened both owner paths in Chromium, WebKit and Firefox. The anonymous release check requires matching HTML and API revisions. Both recovery and owner database prerequisites are checked on isolated fresh and upgraded installations.

## Read-only production checks

Public health, support, terms, privacy and account deletion responded with HTTP 200 on the live deployment at 7faf1e19. Both /owner and /owner/ returned 404. Public service reports showed AI configuration, preview automation and inactive live messaging and payments. No AI response, real delivery or payment was tested.

The hosted migration list ended at `follow_up_invoice`. The candidate requires [four forward migrations](store-lifecycle.md#before-any-change) after a verified backup and approval. Apply account recovery, owner releases, store subscriptions and follow-up delivery in order. The Vercel variable inventory showed scheduler and mail key names, with deletion enablement, worker connection and Apple revocation keys absent. Names alone do not verify values. See [worker requirements](account-recovery-handoff.md).

On 31 December the [service access report](release-access.md) found the recurring login scoped. Personal mail and follow-ups still need dedicated logins. Deletion and subscription runtime roles depend on the uninstalled migrations. The production environment inventory lacked the dedicated personal mailbox, follow-up, deletion and store settings. The metadata-only deletion check also found one retained copy. No hosted credentials, roles, records or switches changed.

## Evidence and handoff

On 30 December the integrated local candidate passed 2,044 API tests, Ruff, strict Python checks across 189 files, TypeScript and regeneration of the public API, client types and design tokens. The store asset checker passed. The repository suite passed all 204 checks. Both the clean 69-migration database and a restored earlier database passed on PostgreSQL 17.12. The signed-store rows in the [matrix](play-billing-sandbox.md#release-acceptance-record--29-december-2026) remain open.

The packaged browser suite passed 79 cases, including 20 Google Play scenarios with a simulated native bridge. The separate reminder suite passed 13 cases. An additional run covered data exports, recurring schedules, navigation and weather. The local Android build used synthetic authentication, passed 32 JVM tests and produced a debug APK and an unsigned release bundle. The Android package audit returned zero advisories after updating tar and minimatch. The Python audit retained the approved Pillow exception. Swift parsed for both targets and a portable harness passed 44 cases with test doubles. These results do not cover a signed install, the App Store or the Play internal track.

The earlier baseline API suite passed 1,946 tests with three warnings. Static checks passed across 180 typed files including the deletion rehearsal. A new PostgreSQL database passed the owner, release, subscription, recovery and due-deletion suites. The upgraded fixture also passed the grant and worker rehearsals. Check the current commit’s [hosted results](https://github.com/nasrinaiv0/vayad/pull/73/checks) separately.

The initial integration passed the production web build, Android unsigned package build (137 Gradle tasks, 14 native tests), iOS and macOS Swift parsing, 15 focused browser checks, 189 repository checks with one skip, migration inventory, and isolated PostgreSQL owner, subscription and recovery suites. The combined candidate passed 80 Chromium cases for access, device limits and sharing. All 24 console cases passed after adding two billing-source regressions. The automation branch passed 130 focused mail and runner tests plus the disposable mailbox integration. The Android build used synthetic configuration. Apple parsing is not an Xcode build. No production migration, live email, customer payment or store submission was performed.

The 29 December checkout and account follow-up passed 25 Android JVM tests and unsigned packaging with synthetic public sign-in configuration. A portable Swift harness exercised 27 session, deletion and checkout cases with test doubles. The repository suite ran 200 checks with one skip. Use the hosted iPhone and iPad jobs for the real Apple SDK and simulator screenshots. These checks do not involve a live store purchase.

| Workstream | Pull request | Integrated commit |
| --- | --- | --- |
| Messaging release guards | [65](https://github.com/nasrinaiv0/vayad/pull/65) | 9e96cfec |
| Android and web access | [66](https://github.com/nasrinaiv0/vayad/pull/66) | 4c1401c2 |
| OTP email | [67](https://github.com/nasrinaiv0/vayad/pull/67) | f4f89287 |
| Owner MFA and controls | [68](https://github.com/nasrinaiv0/vayad/pull/68) | 6b15a137 |
| Apple access and Duo | [69](https://github.com/nasrinaiv0/vayad/pull/69) | 0e1653cc |
| Deletion and recovery | [70](https://github.com/nasrinaiv0/vayad/pull/70) | 70085989 |
| Subscription restoration | [71](https://github.com/nasrinaiv0/vayad/pull/71) | fcb71efd |
| Automation and payment safety | [72](https://github.com/nasrinaiv0/vayad/pull/72) | bc7dabf0 |

Before continuing, verify the branch tip and checks. See [owner operations](developer-console.md), [Android device checks](android-provider-sign-in.md), [recovery](account-recovery-handoff.md), [store verification](play-billing-sandbox.md) and [automation](autopilot-progress.md). This checklist supersedes conflicting access instructions in historical records.
