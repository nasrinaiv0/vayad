# Mobile acceptance

**Source review only · 21 December 2026 · Codex**

Separate build verification from approval to distribute. Use the [controlled release procedure](controlled-release.md) for the exact API, database, policies and public URLs. Never reuse receipts from another revision. The identity, retention, legal, country, provider and store reviews remain separate.

## Reproducible checks

On a public pull request, [Mobile verification](../../.github/workflows/mobile-verification.yml) checks out the head SHA with read-only repository access. Standard hosted runners receive no distribution credentials. A skipped or incomplete job leaves that target unverified, unless the run's **macs** job links to a pass of exactly the same Apple files in the last 6 days. Inspect the individual run and download the short-lived evidence before it expires. Keep only redacted logs, hashes, synthetic screenshots and a link to the tested revision.

| Target | Test run | Evidence to inspect |
| --- | --- | --- |
| iPhone and iPad | Generate the project using the verified XcodeGen release. Run `bash apps/apple/scripts/verify-simulators.sh` on a clean Mac. | SDK and Xcode versions, each simulator's tests, resource equality, manifest syntax, app archive hashes, welcome, privacy and Help renders. The VayadSimulator scheme also tests switching policies, returning from the Home screen and a locked cold launch. The CI screenshot option is for disposable simulators only. |
| Mac | Build the Vayad scheme on macOS with signing off. | Compile output. A Mac launch, sandbox entitlements and file save still require separate review. |
| Android | Use the [Android build commands](../../apps/android/README.md) and the CI-only emulator smoke test. | Unit tests, debug APK and unsigned AAB hashes, packaged public configuration, offline navigation from welcome through Templates to the email form on a fresh API 37.2 emulator, and the welcome capture. Only the debug build is installed. |
| Web | Run the sign-in, public entry and compact Settings suites with network isolation on Chromium, WebKit and Firefox. | Layout, keyboard, contrast, reduced motion, privacy routes and export isolation. Simulated native bridges cover contracts only. |

The [Codemagic workflows](../../codemagic.yaml) are manual. Confirm repository access and the intended Xcode pin with the team. A GitHub run cannot establish a Codemagic connection. Never attach a private key, account session, customer export or signed store build to a public job.

Supply only the public Vayad client key for the manual Apple archive and Android sign-in build. The archive checks match the bundled configuration with the approved build inputs. The checks cannot verify Apple authorization, email delivery, provider consent or the account plan. Use the [Apple setup](../../apps/apple/README.md) and [Android setup](../../apps/android/README.md) before device acceptance.

## Privacy review

* Browse templates before signing in. Verify that choosing Standard, an old bookmark of an invoice or a new invoice requires authentication on every platform. Test MFA, logout across tabs, storage denial, expired sessions and account switching. Confirm that clearing records from earlier unsigned versions requires confirmation and cannot affect a signed-in account.
* The provisional [Apple manifest](../../apps/apple/Vayad/PrivacyInfo.xcprivacy) lists app functionality, linked to the account, with no tracking. User ID and email support sign-in. Customer support covers privacy requests. Product interaction, performance and other data conservatively cover operation history, timing and security metadata. UserDefaults reason CA92.1 applies to app-owned preferences. Apple sign-in requests email only. The app also saves names, phone numbers, addresses, messaging names, tax numbers, bank details, amounts and logos in the account, and the manifest lists those too. [Store privacy answers](../../store/README.md#privacy-answers) has the full list.
* Before filing, inspect the archive privacy report, SDKs, network traces and retention of IP addresses, request bodies, backups and provider logs. Reconcile the exact build's handling of invoices, client and business information, free text, identifiers, tax details, amounts, bank information, generated documents and support messages. Only omit transient processing where the provider and service both meet the platform definition. Record purposes, recipients, retention and linkage separately for each platform. Resolve any mismatch in the manifest, public notices and store answers before distribution.
* Confirm Android Keystore use, no browser credential fallback, destination-only file permissions and absence of personal payloads in saved activity state and logs. Test cancellation, process loss, session expiry, provider errors and account changes during a picker. Leave external identity options disabled on Android until a verified native return is supported.
* On a physical device, test the five offline documents with no credentials. Confirm that Help and deletion remain available before sign-in and on Free. On a sandbox account test wrong identity, MFA, revoked access, full device slots, request receipt, cancellation, retries and completed removal across service, identity provider and backups. A receipt only records a request. Verify Sign in with Apple token revocation separately.
* Use VoiceOver and TalkBack, large text, reduced motion and transparency, keyboard navigation, app lock, small screens, iPad split view, rotation, offline relaunch and the minimum supported system versions. Confirm that system UI never obscures a primary action.

## Release evidence to obtain

Record the exact commit, target environment, account class, synthetic test ID, device and OS, timestamps, artifact hashes, screenshots, reviewer, defects and decision. Obtain a separate signing decision and private archive review, working public HTTPS policies and account-deletion link, a monitored support inbox, tested deletion timing, approved retention and country scope, and store privacy disclosures. Keep signing, submissions, commercial activity, live invoice delivery and payments closed pending their respective approvals.

[Apple data definitions](https://developer.apple.com/app-store/app-privacy-details/) · [Apple privacy manifests](https://developer.apple.com/documentation/bundleresources/privacy-manifest-files) · [Apple account deletion](https://developer.apple.com/support/offering-account-deletion-in-your-app/) · [Play data safety](https://support.google.com/googleplay/android-developer/answer/10787469) · [Play deletion requirements](https://support.google.com/googleplay/android-developer/answer/13327111)
