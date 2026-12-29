# Vayad publishing checklist

**29 December 2026 · Codex · Release on hold**

Candidate branch [codex/publishing-candidate](https://github.com/nasrinaiv0/vayad/tree/codex/publishing-candidate). This combines eight workstreams on main 7faf1e19. Deploy only after the checks below. A completed implementation means the code is in the candidate. It does not certify a production service, a signed binary or a store release.

## 1. Account access and sign-in

- [x] Require sign-in for templates, invoices and workspace routes. Preserve public policies, help and deletion instructions. Remove guest, reviewer and account-password paths. Keep device passcode unlock.
- [x] Support Apple, Google and email codes. Test Android external-browser callbacks, one-time verifier handling, cancellation and logout with synthetic identities. Add Apple code entry, AutoFill, paste and a branded email template.
- [ ] Verify hosted Google and Apple clients, callback allowlist, SMTP and actual delivery of the branded email. Check OTP on a fresh install and an upgrade. Revoke sign-in, log out, press Back and confirm no private content returns.
- [ ] Resolve review access with both stores under the no-guest, no-tester rule. No bypass or shared personal credentials.

## 2. Owner console and plan management

- [x] Protect /owner with an existing account, fresh MFA and server-side authorization. Search accounts, review Premium dates and expiry counts, add or end complimentary access and protect external entitlements.
- [x] Manage AI switches, moderation, privacy queues, history and service status. Preview, publish and withdraw plain-text notices for all compatible versions or one version of Web, Android, iPhone, iPad or Mac.
- [ ] Provision the verified owner through the approved database process. Enroll MFA, check recovery, revocation and audit history. Confirm target app versions on each platform. Notices cannot upgrade installed apps or change billing.

## 3. Account deletion and recovery

- [x] Implement a 30-day recovery window, explicit reactivation, suspended-session restrictions, owner lockout, and a leased cleanup worker. Test fresh installations with disposable PostgreSQL users.
- [x] Dump and restore a synthetic baseline on PostgreSQL 17.12. Replay the upgrade, verify tenant isolation, simulate mailbox delivery and run manual erasure with provider failures and a retry.
- [ ] Verify a current hosted backup and an approved recovery plan before the live upgrade. Apply account recovery before owner releases. Configure worker credentials, schedule, heartbeat and alerts. Verify provider revocation, data deletion, holds, shared records and backup retention end to end before enabling requests.

## 4. Subscriptions and paid features

- [x] Implement Apple and Google sandbox restore verification and keep complimentary grants separate from external purchases.
- [x] Direct subscription management, cancellation and refund requests to the store on the receipt. Web and Android show official Apple and Google Play destinations. The Apple app opens Apple subscription settings and Report a Problem. Account deletion never cancels a store subscription. The console protects external plans and can only change complimentary grants.
- [ ] Configure monthly and annual catalogs, native purchase and restore flows, verified renewal notifications and reconciliation. Reflect cancellations at the store-confirmed end of access and process verified revocations. Apple and Google handle store refunds and cancellations. Test Free limits, one versus three accounts, upgrades, expiry, offline access and cross-device recovery. Keep checkout off until the store lifecycle passes.

## 5. Invoice automation and AI

- [x] Recheck the saved invoice and outstanding balance before claiming a reminder. Keep missing or stale records from sending. Exercise mock mail, duplicate send prevention, payment holds, consent and a simulated AI answer.
- [ ] Test payment changes during delivery, retries, bounces, consent withdrawal and real provider responses in an authorized environment. Verify Android AI with the live service. Confirm group and recurring schedules, time zones, cancellation and history. Keep external messaging off pending acceptance.

## 6. Payments

- [x] Add a read-only sandbox balance link and payment checks. No live payment processing.
- [ ] Verify signed provider events, replay protection, ledger reconciliation, link expiry and revocation, disputes, refunds and failure recovery before enabling real collections.

## 7. Mobile layout and release

- [x] Adapt Android to a separating hinge, remove dark dock shadows and page zoom, correct AI consent controls, fit automation add buttons and keep the composer visible in a short window. Adapt Apple navigation and insets for iPhone Duo.
- [x] Integrate the sign-in, MFA and recovery changes. Pass the local build, synthetic browser and database checks below.
- [ ] Pass hosted checks on the combined commit. Test on physical iPhone Duo, iPhone, iPad, Mac, Android phone and foldable devices. Fold and rotate with an invoice, keyboard, sheet, and unsent message open. Check safe areas, large text, TalkBack, VoiceOver, offline behavior, low memory and installation over an existing app.
- [ ] Verify store assets, privacy and data-safety disclosures, support and deletion URLs, current terms, reviewer access, build numbers and signing. Approve migration and release separately. A main merge deploys Vercel and can start a signed TestFlight upload and Android AAB build. Store submission is a separate decision.

## Evidence and handoff

The combined candidate passed the production web build, Android unsigned package build (137 Gradle tasks, 14 native tests), iOS and macOS Swift parsing, 15 focused browser checks, 189 repository checks with one skip, migration inventory, and isolated PostgreSQL owner, subscription and recovery suites. The owner branch passed 21 console browser cases. The automation branch passed 130 focused mail and runner tests plus the disposable mailbox integration. The Android build used synthetic configuration. Apple parsing is not an Xcode build. No production migration, live email, customer payment or store submission was performed.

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
