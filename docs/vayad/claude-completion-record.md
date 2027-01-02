# Vayad implementation and verification record

## 2 January 2027 — Verify the combined TestFlight upload after merge

At `d17d0457` Codex updated and read back the nine open PRs. All eight source heads are included. No review threads were unresolved. The new read-only Mobile verification step checks the heads again on #73. After an approved merge, missing Apple keys now fail the TestFlight workflow. The summary ties the signed IPA digest to the commit, version and build number. A separate job waits for Apple to report that exact iOS build as valid and unexpired. Rechecking processing never submits an IPA. See [the merge and retry procedure](app-builds.md#combined-release-after-pr-73).

All 93 local release and mobile tests passed with disposable keys, fake responses and the JDK, including a lost upload response, rate limits, pending or invalid builds, prefix mismatches and a missing source revision. The new ancestry check passed on the real local commit graph with the eight retrieved SHA values. Both YAML files parsed, shell syntax passed, Ruff passed and three tools passed strict typing. This is Codex’s implementation check. No signing or upload used an Apple account. Reverting this change restores the silent skip for missing Apple keys and removes the processing check.

The owner wants the integrated build sent to TestFlight once all nine PRs land. This is conditional on a separately approved merge. Use a single merge commit on #73 with all eight source revisions included. Merging the source branches separately can trigger existing delivery jobs before integration. Do not sign or upload from a draft branch. Keep public distribution, commercial checkout and live migrations on hold. Codex traced the request to `.github/workflows/iphone-testflight.yml`, `tools/app_release.py`, `apps/apple/scripts/testflight.sh` and the upload tests. Keep secrets on the protected main workflow. Verify the eight source revisions in the combined candidate, require Apple credentials, check the signed version and build after transport, and make a failed status check safe to repeat. Exercise missing credentials, wrong version or platform, pending, invalid, expired and successful responses using local fixtures. Keep TestFlight separate from public submission.

## 2 January 2027 — Stabilize simulator capture and reconcile the nine PRs

Codex gave the simulator photographer two attempts of up to 120 seconds inside the existing 300-second window. It publishes a file only after checking its PNG header and expected screen dimensions. The tests reproduce a partial write, recovery and a second timeout. The staged tree passed 38 store and Apple review tests, workflow validation, mypy and Ruff. A new [Store pictures run](https://github.com/nasrinaiv0/vayad/pull/73/checks) must produce six artifacts before preparing the Apple gallery. All eight original draft heads are ancestors of `07a41ba5`. Keep their histories intact.

Codex checked `07a41ba5` on the draft release branch. Keep the original Apple test journeys and verify their first photo under load. Update [the handoff](../../HANDOFF.md) and all nine draft PR descriptions after checking branch identity. Prepare screenshots and the review package separately. No signing, account changes or store submission.

## 1 January 2027 — Keep invoice totals clear of review controls

Codex fixed a reproduced invoice total overlap on wide and square displays. [ReviewPage](../../apps/web/src/features/invoices/ReviewPage.tsx) places actions beside the invoice when the available pane is at least 700 CSS pixels wide. Short phones get a compact total. Printing hides the action area. The missing PDF bridge now gives an accurate message. Changes affect layout and guidance only. Calculation, permissions, dock and native Apple code are unchanged. Reverting the review styles alone could bring back the overlap.

Three packaged Chromium regression tests passed for Free, Premium, print and the missing picker. All 13 Android capture cases passed with the new synthetic Capacitor bridge. TypeScript, the web build and offline Android verification passed on the `07a41ba5` working tree with these changes. Android build 7 used a test sign-in value and cached unit results. Debug APK SHA-256 `668ab55f210c6b2f5447025a8c168c418c0856211caeb005ab83e92e2982e708`, unsigned release AAB `ffdc268b7da23c419160d25831bdb11c543d5cf6c2e50b50458cea3ee75a0e87`. Neither file is for distribution. Device folds, real file saving and signed account journeys remain open.

Codex owns the Android and web invoice review page. Examine short, square, unfolded, tablet, narrow, large-text, keyboard and print behavior. Cover both plans and a missing file picker. Use only the existing synthetic account and isolated packaged application. Keep the latest screenshots tied to the fixed version.

## 1 January 2027 — Check paid descriptions and prepare an offline review packet

Codex owns the local validation and public-ready artwork. Confirm missing terms or stale English product wording cannot pass the respective Apple checks. Exercise the offline package twice, inspect all screens, check the archive inventory and keep signed evidence and logins elsewhere. The owner still controls agreement acceptance, reviewer access, each production operation and release.

## 1 January 2027 — Prepare foldable store captures

The staged camera passed 36 local store and review checks, Ruff, mypy and shell checks. Confirm actual dimensions and view all exports before refreshing the receipt.

Codex owns the camera, the tablet and foldable layouts and the review export. A prior [Xcode 27.2 run](https://github.com/nasrinaiv0/vayad/actions/runs/53092664414) reported iPhone Duo in the simulator list. Confirm the runtime, actual display and visible invoice or templates before using the shots. Record simulators and synthetic browser views separately from physical acceptance. Keep signing and release on hold.

## 1 January 2027 — Finish the Premium listing artwork

Captured at `53b0dadb`, Apple’s default carousel hid the paid choices. Codex will change only the simulator photographer in `store/apple/StoreScreensTests.swift`, keep the original tab journey covered, and require eight bundled designs and Standard in the public grid. Check both screen sizes from the next run. Shipping code and subscription decisions stay unchanged.

Codex owns the five public panels and the offline review download in [paid-review](../../store/paid-review/README.md), plus the gallery tests. Inspect iPhone, iPad, phone and tablet captures and the final captions. Display subscription status in the artwork. The owner still needs to confirm final products and store records against signed builds.

## 1 January 2027 — Capture the Premium gallery separately

Codex owns the remaining store graphics and validation on `codex/publishing-candidate`. The [camera workflow](../../.github/workflows/store-pictures.yml) already opens the Premium templates using synthetic data but only exports the Free pictures. Preserve the Free gallery, export only the design grid separately and guard [store validation](../../tools/store_check.py) against incomplete files. Inspect the raw captures and all five rendered panels before approving an offline set. Keep private subscription review screenshots and live billing verification pending.

At `3efce5d6`, nine deliberately damaged PNGs passed the store checker and two truncations raised an exception. The revised checker validates chunk lengths and checksums, the compressed pixel stream, row sizes and the final chunk before accepting our non-interlaced RGB or RGBA exports. All 11 cases now fail safely. All 42 original files and 20 store tests passed. The repository suite ran 207 tests with one JDK skip. All 15 release tests then passed with the full local JDK and disposable signing fixtures. Ruff, mypy, camera shell syntax and the workflow's separate file paths passed. No signing keys, account data or billing behavior changed. Check the fresh Apple artifacts before rendering. A revert would restore header-only validation and remove the separate export.

## 1 January 2027 — Avoid overlapping captions and keep scene changes smooth

Codex (GPT-6) implemented and reviewed the corrected timeline for web and Android. The [slow output](../../apps/web/tests/film-narration.spec.ts) and [delayed frame](../../apps/web/tests/film.spec.ts) regressions failed first. Both passed in the 54-case local suite, including complete playback and accessibility. The production build and TypeScript passed. See [PR #73](https://github.com/nasrinaiv0/vayad/pull/73) for results at the new commit. No Apple code or assets changed. Signed device testing remains open. No independent review or release approval.

## 1 January 2027 — Keep the picture with the narrator on a busy device

Codex (GPT-6) implemented and reviewed the web and Android timing change. The [soundtrack](../../apps/web/src/features/film/soundtrack.ts) starts late tracks on the same audio clock. The [timeline](../../apps/web/src/features/film/timeline.ts) follows delayed output without a rewind. Three [focused cases](../../apps/web/tests/film-narration.spec.ts) and TypeScript passed. The end gap in a virtual speaker run went from 1,229 ms to 32 ms. This measure covers one workload. Physical devices, sound routes and interruption behavior remain open. See [the current checks](https://github.com/nasrinaiv0/vayad/pull/73/checks). No independent review or release approval.

## 31 December 2026 — Keep reduced-motion playback on time between repaints

Codex (GPT-6) implemented and reviewed the timing change in [timeline.ts](../../apps/web/src/features/film/timeline.ts). Firefox can pause the document clock between paints. A new [playback test](../../apps/web/tests/film-narration.spec.ts) reproduced a stuck first scene before the fix. The two reduced-motion tests and TypeScript passed. Passive runs in Firefox with a fixed view and with six resizes finished all five scenes, held the last one for 7.2 seconds and reached sign-in. No tap, continuous redraw or audio permission was needed. Check [the current PR results](https://github.com/nasrinaiv0/vayad/pull/73/checks) and verify physical audio, rotation and accessibility on signed devices. No independent review or release approval.

## 31 December 2026 — Keep Android navigation available during the introduction

On draft PR #73, Codex (GPT-6) removed Android immersive mode after a fresh emulator at f066f013 displayed a system button over playback. The [native bridge](../../apps/android/android/app/src/main/java/com/nasrinai/vayad/BarStylePlugin.java) keeps system controls readable and the film unobstructed. The emulator rejects a full-screen confirmation even if it also sees the film. All eight packaged cases, three focused browser checks, 13 repository tests, TypeScript and 32 Android JVM tests passed locally. The debug APK and unsigned AAB both contained byte-identical copies of the score and narration. Both packages contained the native and web parts of the bar bridge and the scene label. Gradle 9.9.4 completed 137 tasks with a future Gradle 10 deprecation warning. Verify [current checks](https://github.com/nasrinaiv0/vayad/pull/73/checks) and use [HANDOFF.md](../../HANDOFF.md) before any production work. Apple inputs and media are unchanged. No signing or publishing approval.

## 31 December 2026 — Keep the introduction legible and audible through a cold start

Codex (GPT-6) updated the web and Android film, Android emulator screen detection, regression suites and [HANDOFF.md](../../HANDOFF.md) after b4ad35f3. Test the opening on a cold start and play through the end without pausing the clock. A previous caption could remain after the fade. Music and narration now arrive independently, with a bounded wait for decoding and an early permission cue. Nine targeted audio checks passed, including the cold decoder, either file arriving late, early taps and denied autoplay. The prior Android screenshot showed the right screen while its label check failed. Verify the new [mobile workflow](https://github.com/nasrinaiv0/vayad/pull/73/checks) and Android Back. Both unchanged Apple targets passed on b4ad35f3. Keep release and live changes on hold. No independent review.

## 31 December 2026 — Play the introduction automatically with sound and remove the player buttons

Codex (GPT-6) owns this implementation on PR #73 after 8b73799d. The first launch and Settings replay now use the same button-free introduction. Tap to pause and resume, swipe up to skip, swipe sideways for scenes or use the keyboard. On Android Back closes the film first. On browsers that require a gesture the first tap starts audio at the current frame. Reduced motion keeps captions and narration over stills. Apple respects Silent Mode and supports custom accessibility actions. Keep sign-in and the guided setup separate.

The implementation and regressions are under apps/web/src/features/film, apps/web/tests/film*.spec.ts, apps/apple/Vayad, VayadTests, VayadPublicTests, apps/android/scripts, tests/test_mobile_access.py and tools/film/picture.mjs. The 44 Chromium film cases passed across runs, including both late-delivery tests repeated with controlled responses. Eight packaged checks, TypeScript, seven portable Swift tests and both Apple target syntax checks passed locally. All 205 repository tests passed across two runs, including the initially skipped Java test with the isolated JDK. Chromium played both tracks before any input when allowed. Restricted browsers showed a short cue and started sound on the first gesture. The virtual audio check used a passive observer so measuring it could not unlock audio. Check the new [GitHub build and simulator evidence](https://github.com/nasrinaiv0/vayad/pull/73/checks), then confirm the speaker, interruptions, TalkBack and VoiceOver on physical devices. [HANDOFF.md](../../HANDOFF.md) tracks the release hold. No independent review or release approval.

## 31 December 2026 — Keep the handoff current and surface blocked deletion polls

Start at [HANDOFF.md](../../HANDOFF.md) on draft PR #73. Its starting application revision a13cc917 passed all five workflows, including 2,060 API and 205 repository checks. Both multi-account and damaged-map cases passed three times serially after earlier timeouts. Three session-refresh cases require the development server and passed there. For the new worker change, consult the current PR results. The [operator preflight](release-access.md#check-account-deletion-separately) observed one blocking backup schema and the pending scheduler on production. The worker refused a false healthy heartbeat on both empty and due queues in isolation. A previous heartbeat can be visible for up to two hours. No hosted schema was removed. Keep live release and erasure on hold. Always update the root handoff with material evidence, unresolved work and the next step.

## 31 December 2026 — Update API and Android build dependencies after new advisories

GitHub's review of 42c8e428 found GHSA-2xrw-5p2q-h55j in the web build tools and two moderate findings in Android tooling. Codex changed only the affected npm dependency trees and records. Clean installs and low-threshold audits passed. The API schema regenerated without a diff. Vite, TypeScript and branding checks passed. Retain the separate signed-device and deployment gates.

## 31 December 2026 — Verify service access before enabling mail, deletion and billing

Resume on draft PR #73. The prior app revision 5db425c2 passed all five hosted workflows. The new change isolates personal mailbox access and validates credential configuration. Read [service access](release-access.md) before provisioning. Recurring access is scoped. Personal mailbox and reminder logins are missing. Deletion and store roles await approved migrations. The report checks flags and membership only. Rehearsed with disposable PostgreSQL and synthetic providers. Local results were 2,060 API tests with three warnings, 205 repository checks, static analysis and store checks. Require hosted checks for the new head, a verified recovery point and owner approval before live work.

## 30 December 2026 — Subscription descriptions for store review

All 2,044 API tests, 204 repository checks, 79 minified browser checks and the store validator passed locally. The subscription files are proposed text for owner review. App Store Connect, Play Console and the live listing were not edited. Verify each product, actual signed build and purchase screenshot before release. Recheck all saved Apple locales with the authenticated read-only check. The public metadata URLs passed separately.

## 30 December 2026 — One settled charge per checkout

Reproduced a second allocation with signed synthetic PayMongo evidence. PostgreSQL 17.12 then passed the isolated two-connection settlement and arithmetic checks, including the independent Maya inquiry and held excess. Another 121 targeted API tests passed. Strict typing passed across 189 files, including the settlement rehearsal. This remains an isolated proposal, outside the four candidate migrations. Real merchant reconciliation, reversals, disputes and delivery still require separate approval and verification.

## 30 December 2026 — Expiry recovery and packaged mobile checks

The minified Android and web CSS dropped the plane’s centering when the transform and translate shared a rule. The static pose and animated path now have independent positions. Running the release bundle also exposed a preview routing difference for the generated help page. The preview server now reads that file from the build. Six packaged Chromium checks passed, including 201 positions at five sizes, signed-in and signed-out help links, Android Back and both expiry paths. Run them with VAYAD_TEST_BUILD=1 npm run test:browser -- --grep @packaged. The isolated build lives under build/packaged-tests. Store transactions still require signed verification.

## 30 December 2026 — Tie store purchases to the active login and keep restore available

Codex committed the native clients against the store API in 53aebef1. The Play restore regression occurs when DeviceGate rechecks a changed plan. Keep its listener outside the remounted private profile and retain the assertion for one verification. Both clients support restore while sales are paused. Keep publication on hold. The [checklist](publishing-checklist.md) and [store rollout guide](store-lifecycle.md) identify remaining device, provider, backup and approval work. Android packaging used synthetic configuration and produced no signed release. The repository suite passed all 201 checks. Check the exact GitHub revision and hosted macOS jobs before citing Apple simulator results.

## 30 December 2026 — Protect subscription access and reminder delivery

The API, SQL, native and web contracts now include store mode, purchase permission, restore, delivery protection and account export. Read [store-lifecycle.md](store-lifecycle.md), [delivery-acceptance.md](delivery-acceptance.md) and [publishing-checklist.md](publishing-checklist.md) before enabling any switch. The previous checkout-only handoff predates the production verification path. The release remains held. Codex verified 2,029 API cases, Python checks on 187 files, isolated clean and restored databases, account erasure and competing receipt claims. Production remains at 7faf1e19. Confirm backup recovery and obtain approval for all four migration files before the merge. Signed store acceptance, public metadata checks, provider permissions and an ordinary dedicated reviewer account are still outstanding. Never use store fixtures or a complimentary plan as proof of a commercial purchase.

## 30 December 2026 — Optional coarse weather and plan-aware help

Codex implemented and reviewed Apple, Android and web weather and personalized support access with separate client agents. New Apple clients use Core Location and Android uses its coarse-only bridge. All fall back to the regular background. The public guides and essential contact routes remain available. The weather and help checks used controlled locations and synthetic accounts. Real permission prompts, on-device backgrounding, MET Norway terms and the final store disclosures remain release checks. See [the evidence](master-remediation-progress.md#30-december-2026--optional-coarse-weather-and-plan-aware-help).

## 30 December 2026 — Release follow-through from 29c43c2a

Codex resumed the checked 29c43c2a release branch. Work separates store purchase identity and renewal processing from test checkout, checks overdue delivery against payments and opt-outs, and covers opt-in weather plus Free support limits across supported clients. Recheck release docs, legal disclosures, migration hashes, provider and device gates, CI, screenshots and handoff. Do not enable sales or public release from local test evidence.

## 29 December 2026 — Keep nested invoice screen helpers on the Apple main actor

Codex reproduced the Xcode actor errors from the iPad run for 2b7b4758 using an extracted send helper. Added explicit main actor isolation to each local view function in an invoice capture callback. Type checking passed in Swift 5 and 6 modes. Apple source parsing and all 201 repository tests passed. Require successful iPhone and iPad tests, including the Free invoice captures and Add another account, before recording simulator acceptance. No production changes.

## 29 December 2026 — Isolate Premium and Free invoice screenshots

The [bf8cd053 iPhone job](https://github.com/nasrinaiv0/vayad/actions/runs/52580851448/job/162697217919) captured the Free account sheet and the new sign-in screen in light, dark and large text. Account tests passed. Paid invoice fixture files prevented three Free invoice screenshots. Codex isolated the fixture lifetime and added a test that writes a paid draft and opens a different Free login with no previous content. Both Swift targets parse and the 46 expected invoice screens are preserved. A Linux harness with framework test doubles passed all 49 isolated tests. The test service’s Linux URL protocol cannot reliably separate delayed requests from several tests in one process. Check Xcode evidence on the latest [PR #73](https://github.com/nasrinaiv0/vayad/pull/73/checks). Do not relax protection of another account’s files.

## 29 December 2026 — Returning accounts keep the avatar reachable

Codex fixed account access after signing in to an existing workspace on the web and Android. The browser failure in [the previous verification run](https://github.com/nasrinaiv0/vayad/actions/runs/52580851541) reproduced with the skip link intercepting the profile button. The new test checks initial focus and real avatar clicks. The Premium test verifies which account regained the screen. The fix leaves keyboard access intact. Nine focused Chromium checks passed, including two concurrent workers and coverage of the original failure. Four repeats under load passed all 12 checks. Chromium, Firefox and WebKit passed all 15 sign-in, cancellation and account limit checks. The web build and 201 repository tests passed. Recheck [PR #73](https://github.com/nasrinaiv0/vayad/pull/73/checks) on its latest commit before merging. Keep store release on hold.

## 29 December 2026 — Make the native account action visible at first open

SettingsScreensTests and reader_screens.py cover the Free account sheet and three sign-in views without a real login. A missing capture failed the local contract before implementation. All 20 Apple Settings checks passed afterward. Both Swift targets parsed and the repository ran 201 checks with one skip. Inspect the new hosted iPhone and iPad captures, including large text, before treating those layouts as verified. Prior b72c78d8 Firefox passed all 20 local account, recovery and Play cases. No approval, store action, live account or deployment.

## 29 December 2026 — Abandoned sign-ins, Apple deletion and Play test checkout

Codex tested the late-login regression before and after the fix in accountAddition.ts and NativeAccount.swift. The portable harness passed 27 session, checkout and deletion tests. Swift parsed for both targets. Chromium passed 18 targeted cases, including the Play bridge and Android logout. WebKit passed 13 account and recovery cases. The repository suite ran 200 tests with one skip. Verify the new WorkWorld cleanup in hosted Xcode, inspect the screenshots and repeat on signed devices. Tests use simulated stores, synthetic sessions and disposable local records. No production or App Store Connect changes.

## 29 December 2026 — Add another account without losing the current sign-in

Tested the account sheet, secure handoff, failed and canceled sign-ins, browser PKCE, MFA and a late Android provider callback with synthetic identities. All seven new browser tests and 18 related cases passed. The portable Swift harness passed 13 session and eight checkout tests. Both Swift targets parsed and TypeScript passed. Repeat on physical devices, including provider cancellation, swipe dismissal and a vault failure. No live identities, deployment or purchase.

## 29 December 2026 — Native store test clients and disclosures

The portable Swift harness passed 18 session and checkout tests with synthetic stores, and Android passed 25 JVM tests plus release Java compilation. The repository suite ran 200 tests with one skip. Check the hosted Xcode run and signed device matrix before treating a native build as verified. Public sales, uploads and production entitlements remain on hold.

## 29 December 2026 — Protect work across sign-in changes

Checked Android provider return, device reservations, Premium boundaries, vault failures, logout and locked work in Chromium. The Android checks use a simulated bridge. Sign-in on a physical device remains open. The next change should open the sign-in screen before leaving the current account.

## 29 December 2026 — Apple product page and protected account recovery

An independent iOS audit found that an expired login or downgrade could block the owner of a locked invoice. Ten session tests in the isolated Swift harness now cover the owner marker, file ownership, paid to Free transitions, older files, blocked secondary logins and logout before unlock. Five test checkout state cases also passed using simulated transactions. The toolchain used local vault, draft and chat fixtures. Run Xcode for the full app. Store metadata instructions and open requirements are in [Apple review](apple-review.md). App Store Connect was not edited. A passing local check does not verify what a reviewer will see.

## 29 December 2026 — Logout and switching on Apple, Android and web

On Apple see AccountSlots.swift, NativeAccount.swift, AccountViews.swift, WelcomeView.swift and SessionTests.swift. On Android and web see DeviceGate, deviceAccounts, leftRecords and the account sheets. A Supabase SIGNED_OUT during an intentional departure clears the local data once, even if the remote revoke response arrives later. A session timeout alone never does. A paid switch stores only a salted association. Repeat on a device upgraded from the rejected Free sign-in screen. Check the next login can only see its own work. Keep ordinary provider or email-code sign-in, with no password or guest access. The earlier revision df3e5c84 passed all five GitHub workflows including iPhone and iPad.

## 29 December 2026 — Authenticated test checkout server

Codex added two personal-session endpoints and generated the OpenAPI and web types. Exact Vayad user UUIDs and per-store switches restrict the real app identifier to approved testers. TestFlight uses a sandbox server token and the current signed transaction. Play uses an Android Publisher token, a license-test marker and a fresh lookup after acknowledgment. Earlier local paths retain their separate debug restrictions. See [build instructions](store-test-builds.md) before enabling either switch. Live subscription records remain untouched. Signed-device testing, native clients, catalog provisioning and live reconciliation are outstanding. The synthetic API suite passed 1,946 tests with three warnings.

## 29 December 2026 — Simulator regressions

Codex traced [two iPad failures](https://github.com/nasrinaiv0/vayad/actions/runs/52459162848/job/162284260709) to outdated expectations. A locked sign-in uses OTP and verify before user and capabilities. The unchanged retention document retains revision 2026-12-28.1 while three policies use 2026-12-29.1. Pin all four revisions in the offline test. No sign-in behavior or legal text changed. Swift parsing and a comparison with the source JSON passed locally. Recheck hosted Xcode jobs.

## 29 December 2026 — Owner startup and release verification

Codex reproduced a failed DOM removal when loading the built owner page. Vite had put shared code in the invoice entry, which ran alongside the owner console. The build now isolates both roots, rejects cross-imports and emits the full commit for the anonymous release smoke check. Both CSP cases passed in Chromium. The packaged sign-in page worked in Chromium, WebKit and Firefox at /owner and /owner/. This tests startup only. The production alias still returned 404. MFA and production access require a separate check.

The forward migration workflow now fails on missing recovery or owner release prerequisites. All nine owner checks passed on fresh and upgraded PostgreSQL fixtures. The recovery-only fixture reproduced the gap. Hosted metadata still showed neither upgrade. No production change. The owner clarified that purchase testing awaits a checkout-enabled build. Treat earlier reported passes as unlinked to this candidate. Continue with sandbox checkout while keeping public distribution on hold.

## 29 December 2026 — Paid release hold and recovery verification

Codex continued [PR #73](https://github.com/nasrinaiv0/vayad/pull/73) from 58a8ee76. The owner will create an ordinary account for store review. The console can grant complimentary access after MFA. Keep sign-in mandatory. Do not publish a Free-only substitute. The [review steps](store-review-access.md) and [purchase test matrix](play-billing-sandbox.md#release-acceptance-record--29-december-2026) distinguish complimentary review from actual checkout. Confirm Google Play's reusable access requirement before submission.

Two new browser cases reproduced an editable plan when the source was missing or contradicted the stored expiry. The console now keeps those plans read-only and checks again before sending an edit. A synthetic SQL session gained and lost Premium through the separate MFA owner while always denied access to the console. Store plans rejected all three edit operations.

The authenticated deletion timer defaults to disabled. The upgraded synthetic database exercised both the operator command and the scheduled worker with a provider outage, retry and replay. No real grants, deletion, deployment, purchase or signing action. See the [current checklist](publishing-checklist.md) and [worker handoff](account-recovery-handoff.md).

## 29 December 2026 — Store support and sign-in checks

Codex continued [PR #73](https://github.com/nasrinaiv0/vayad/pull/73) from f669b055. Apple plan and deletion screens link to Apple only. Web and Android offer Apple and Google Play under Cancellation & refunds, including during recovery. Store actions are external, require the store account, and do not grant access. The public help link goes through the protected template route. Updated policy versions keep prior text digests. The mobile audits tightened Google callbacks on Apple and removed unused provider credentials before Android vault writes. The iPad recovery test now authenticates by OTP.

Codex reviewed the 320 px synthetic plan captures and checked the official destinations and touch targets. Local tests covered account suspension, Android restart and logout, expired sessions, and responsive plan comparison. The web suite uses local identity fixtures. No production approvals, signed builds or store interactions. See [publishing status](publishing-checklist.md) and [the remediation log](master-remediation-progress.md#29-december--integrated-candidate).

## 27 December 2026 — Publication checks

Codex reproduced a release check failure on `3460d6e2`. Both public capability reports include `message_apps` now. The older checker rejected even an empty list. Four tests failed with the current response shape before the correction. The checker now requires the empty list on both routes in preview and production. A contract test compares the fixture's keys to OpenAPI. Missing, enabled and malformed lists still stop the check. No service flag, app behavior or deployment setting changed.

The 12 release checks, 180 repository tests, 56 relevant API tests, Ruff and whitespace checks passed locally. Codex read the three public responses through Vercel and checked the status codes, no-store headers, media types, revision and response data with the updated validator. This was a check of the live replies against the new code, separate from a deployment of that code.

The [main Apple job](https://github.com/nasrinaiv0/vayad/actions/runs/52078634677/job/161029898107) validated and uploaded build 108.1. It predates [password sign-in](https://github.com/nasrinaiv0/vayad/pull/64). Verify the actual review build and its processing status before submitting. No store action is part of this code change.

## 28 December 2026 — BILL1 sandbox restore

Codex implemented [Apple and Play test restores](play-billing-sandbox.md#restore-a-test-purchase) in [#71](https://github.com/nasrinaiv0/vayad/pull/71). Server reads check the signed-in owner's opaque binding on every attempt. Apple verifies signed transaction and renewal data. All 88 synthetic billing tests, strict mypy, Ruff and the OpenAPI comparison passed. The [progress record](master-remediation-progress.md#28-december--bill1-sandbox-reconciliation) tracks the checks and handoff. Codex still needs approved store configuration and sandbox evidence, native checkout, Play acknowledgement, certificate revocation checks and durable provider reconciliation. No customer access or production permissions changed.

## 27 December 2026 — Invoice models

Codex · Independent of the in-progress native work. On main `c908385`, the template generator shared its model setting with chat. A dedicated template setting selects a single approved JSON route. The [model guide](invoice-models.md) lists four layout models and seven image models. The backend checks the response, retains the invoice schema and applies the same ownership, plan, quota and privacy controls. The free route requests zero input, output and request prices. No automatic switch to a paid model is permitted on failure.

The initial configuration tests failed on the old implementation. The updated server passed 1,390 API tests with three warnings, Ruff, strict mypy on 145 files and generated contract checks. Provider replies were simulated. The artifact test covers saving the vector design with an inline picture, loading it again and printing the resulting PDF. Vercel confirmed `VAYAD_OPENROUTER_TEMPLATE_MODEL=z-ai/glm-5.3:free` in Production and Preview. No account access, generation quality or actual charge was tested with OpenRouter. The next authorized server release must include this change to use it.

## 27 December 2026 — Password sign-in on web and Android

On 28 December, Codex reproduced the two yellow underlines while typing. Both the icon container and the nested input rendered a focus shadow. The shared sign-in styles now use a single neutral fill, icon and label emphasis, with a system outline in forced colors. The six new sign-in focus checks failed before the change and passed after it on Chromium, Firefox and WebKit for web and simulated Android. Reviewed both dark surfaces with synthetic long text. TypeScript and the production build passed. See the current PR for hosted checks and the Android capture.

Codex added **Use a password** to the shared sign-in form for existing accounts. Email codes stay first. The new path uses the installed Supabase client and the same user, MFA, plan and device checks. It cannot register an account. The form clears passwords on submit, method change, leaving the screen and backgrounding. It never stores a password in React state. Deletion keeps its existing verification.

The tests reproduced a missing control, focus staying on the switch, clipped links on short phones and a disabled provider looking like a mistyped password. The Android check also used to accept a screen without the second method. It now requires both enabled buttons in the isolated WebView. In the expired sign-in tests, skipping setup traverses history. The test now follows **New invoice** from Home so a pending Back cannot replace a forced URL.

On 28 December, Codex reproduced the clipped legal links at 390 × 664 with larger text. A hosted retry still clipped the first link. Below 720 pixels the plane and heading now share a row. The plane keeps its 44-pixel Home target. A screenshot revealed an extra 44 pixels above the password heading, which failed a new WebKit check before the final style change. The two methods now align.

The local run passed 219 password, arrival, session, device record and entry cases plus 18 temporary screenshot checks across Chromium, Firefox and WebKit. After the alignment fix, all 54 arrival and password cases and all 18 screenshot checks passed again. The browser tests now wait for Home when skipping setup before following another route. This keeps an outstanding Back transition from replacing the test's next action.

Local checks include 178 repository tests, all eight mobile access checks, Ruff on the changed Python files and a production bundle with TypeScript. See the pull request for browser results, hosted mobile verification and the commit. Before release, check autofill, keyboard dismissal, backgrounding, sign-out and Back on a clean Android install. No migration, entitlement, secret, native Apple change or new dependency.

## 22 December 2026 — Android build dependency

Codex · PR #43. The [foundation failure](https://github.com/nasrinaiv0/vayad/actions/runs/50929232095/job/157217064165) at `96a77a7` reproduced on both lockfiles. Keep Capacitor 9.2.0. The scoped Android override selects MIT-licensed `plist` 5.0.1. A clean install, strict npm audit with zero findings, dependency tree, CycloneDX SBOM, CLI version, type check, web build and Capacitor sync passed. The separate `review_mobile_vayad` session verified the lock, SBOM and direct, wrapper and default-import XML checks on Node 24.22.3. The local Gradle run could not recognize the installed SDK 37.2 platform. Use the latest hosted build and emulator receipts before accepting packaging. No product, signing or release configuration changed. The updated [handover](next-agent.md) also records the 176 passing combined Chromium checks in the [verification guide](verification-2026-12-21.md).

## 28 December 2026 — Check sign-in emails before delivery

Codex reproduced Go's HTML context error with a synthetic email ending inside a tag. A complete template now has a single code and an escaped sign-in link. [Recovery instructions](email-templates/README.md) distinguish new and returning accounts. The offline check executes the template. The optional project check is read-only unless an authorized operator explicitly selects the repair flag. Tests use synthetic credentials and an in-memory transport, including partial bodies, incompatible code lengths, redirect rejection, readback differences and output privacy.

The brand header uses the public 128-pixel PNG, shown at 40 pixels. Codex checked that the file served by Vayad matches the official asset, tested the layout with images blocked and kept an independent text label. Checks use Go 1.27.5, go test and go vet. Browser previews used synthetic values in light and dark mode at 320, 390 and 800 pixels. No app change, dependency, migration, delivery or hosted modification is part of the check. A real inbox and a clean device still need a separately approved delivery test.

## 27 December 2026 — TestFlight package verification

Codex traced the [last main upload](https://github.com/nasrinaiv0/vayad/actions/runs/51985727306) at `c908385` through archive success to a cloud signing refusal on the app and widget. The store key and profiles remain an owner action. No upload or review was completed. See [app builds](app-builds.md#testflight-audit-on-27-december-2026).

On `codex/testflight-preflight` the Apple scripts check both targets, build, app identity, privacy file, capabilities, signature and profile before delivery. Only the verified IPA goes to Apple's validation and upload commands. Existing RSA distribution keys can be reused. Profile replacement is limited to the correct App ID, type and name. The new local tests simulate Apple. They reproduced missing widgets, stale profiles, mismatched builds and unchecked re-export. Check the PR for the current commit, macOS and CI results. A merge also deploys main and starts the real Apple workflow. The owner must approve both. No database or Android build change.

## 28 December 2026 — Passwordless console and sign-in boundary

Codex · [PR #68](https://github.com/nasrinaiv0/vayad/pull/68). Owner correction after `5ff9b008`. The [developer console](developer-console.md) offers email codes for existing accounts only, then checks a fresh authenticator code and the server owner role. Removed guest invoices, tester invitations and reviewer controls across all clients, the API, generated contracts, workflows and database files. No migration is introduced by this PR. The public route test and console login test each failed before the change.

The production web build, type check, route lint and migration checksums passed locally. Synthetic browser checks exercised the email form, rejected codes and fresh MFA. The first suite still expected the withdrawn reviewer control and ran during the removal. Use the clean rerun and [current PR checks](https://github.com/nasrinaiv0/vayad/pull/68/checks) for acceptance. The iPad job was cancelled on the previous head. No real account, live service, signing or production data was involved.

Codex ran 261 repository and API checks, all passing with one Starlette deprecation warning. The layout check at `c111189e` still looked for the removed switch in Overview. Verify the Overview grid itself and check the grouped account label under Accounts. Recheck both sizes on Chromium, WebKit and Firefox. The local suite also encountered 30-second timeouts during simultaneous builds, so use the latest CI run for complete browser acceptance.

## 28 December 2026 — Apple device unlock

Codex started from `7faf1e19`. The owner selected a device passcode in Apple's prompt. [Choices](../superpowers/specs/2026-12-28-device-unlock-and-console.md) · [Implementation plan](../superpowers/plans/2026-12-28-device-unlock-and-console.md).

On iPhone and iPad, App Lock and the returning-account screen now offer a device passcode separately from Face ID or Touch ID. The explicit passcode button asks LocalAuthentication to evaluate a device-passcode access control. Only the system receives input. A fresh authenticated context can go once to the existing Keychain check. The foreground cover stays in place until success. Tests cover a stale reply after backgrounding, rejection, cancellation, double taps, cold-start privacy and handing off the accepted context.

The missing choice failed a repository test before implementation. The 61 focused Apple repository checks and Swift 6.2.3 source parsing passed. Check simulator results and inspect both screen sizes on the proposed commit. Real passcode, biometric enrollment, cancellation and Keychain behavior require a physical device. No signing, deployment or store submission is part of these tests.

## 21 December 2026 — signed-in workspace and automation

The [next agent handover](next-agent.md) records the local setup reconciliation at `f9a135b`, the Apple update at `6710c1a`, outstanding provider and currency checks, and the order of work. Use the [verification guide](verification-2026-12-21.md) to reproduce the combined source. Read current PR results before relying on any older entry.

**Setup confirmation · Codex, PR #43.** A 390 × 844 capture showed the fixed confirmation covering Skip and repeating the fox. The account-scoped `SignInFeedback` in `main.tsx` and `features/account/SignInCelebration.tsx` now moves one live status into `SetupProgress` in both onboarding flows. The header restores progress in place after 1.4 seconds. Closing setup drops the message. The existing account checks, timers and output permissions still apply. No new storage or API.

Both layouts failed the original overlap test. The independent `review_mobile_vayad` source review identified an early-Skip replay and a test that missed zero opacity. Codex reproduced the replay, fixed it, checked progress opacity and obtained a second source review. During verification Firefox also crashed on the old read-only property assertion at the preceding source revision. `onboarding-hardening.spec.ts` now checks the HTML attribute, enabled state and inability to edit during the pending code exchange. Together with the two new `plans-and-device.spec.ts` cases, all three tests passed on Chromium, Firefox and WebKit after synchronizing with `93922e9`. Strict TypeScript and 40 repository checks passed. Repeat on physical devices with assistive technology and approved test identities.

Codex integrated #42 into the signed-in candidate and verified #43 at `a96e526` and the Apple preview changes on #44. The [handoff](continue.md) identifies the next actions and the [change map](change-map.md) records implementation decisions. Keep [per-revision test results and review findings](verification-2026-12-21.md) separate from deployment, provider and physical-device acceptance.

## 28 December 2026 — AutoFill, Paste and sign-in codes

Codex · [PR #69](https://github.com/nasrinaiv0/vayad/pull/69), starting at `e24691930da1c753aef42ceff1bd8ad75fae4306` on `7faf1e19f7245a97e7151cc32aea807b4fe1bcfa`. The owner's decision to remove account passwords supersedes the #64 sign-in instructions. First guard Apple, Google and email code access. Remove the password controls and grant from SignInView and NativeAccount, retire their captures and exercise session renewal, MFA, deletion, invoice editing and export with synthetic code sign-in. Keep device unlock and server authorization intact. Run isolated Swift and repository checks, then inspect unsigned simulator checks. Reviewer access must work independently before submission. No hosting, credential or distribution changes.

Owner follow-up · Require sign-in for the app, including templates. Keep only introduction, help, legal documents and sign-in or deletion entry public. No guest or tester accounts. Update the store checklist for the unresolved Apple review requirement. Codex will also audit iPhone Duo using Apple's guidance, test fold geometry and resize continuity in isolation, and keep actual pose and camera checks open.

Codex · The optional notice from #68 uses the authenticated `release_notice(p_platform, p_version)` call once when the signed-in workspace opens. Test iOS, iPadOS and macOS with synthetic replies, including an absent function, null, expired identity and refusal. Plain text and dismissal only. The notice must never affect sign-in, authorization or app availability.

Implementation · Codex removed account password input, the dedicated grant, password screenshots and public template access. Apple, Google, email codes, MFA, app lock and deletion remain. The signed-in Home view can dismiss an optional text notice. No request runs at the sign-in gate. iPhone Duo now uses native account and navigation labels on vertical bars and keeps single-column forms, template selection and the composer clear of active folds. Read the [Duo audit and device checks](../../apps/apple/README.md#iphone-duo-checks).

Evidence · The two sign-in regressions failed before the change. Swift 6.2.3 on Linux ran 13 isolated tests with service stubs and temporary platform adapters five times after a test began waiting for asynchronous logout. The sign-in checkpoint ran 184 repository tests with one skip. The expanded changes passed 61 Apple checks, 19 native release checks, store file validation and Swift parsing for iOS Simulator and macOS. The added window resize, invoice edit and PDF tests require Xcode. Check the published revision and captures on #69. Actual Duo poses, delivery and device acceptance remain open. App Review access under 2.1(a) is blocked. No merge, deployment, real account, signing or submission.

Codex traced both simulator export failures in run 52239787142 to the prefix shared by four code images. The exporter now recognizes dark, large and authenticator variants before the default. The extraction test checks all four names. Rerun the native jobs at this revision.

Codex added the native Apple Paste control to the existing one-time-code field in `Features/SignInCode.swift`. The keyboard, VoiceOver and paste have one input. Six visual places react to focus and entry. Both Reduce Motion settings disable their animation. An email code and an authenticator code still use their own verification path. No app clipboard polling, persistence, new dependency or logging. The resend countdown uses its deadline when returning from Mail.

The old reader took the first six digits even from longer input. `Core/VerificationDigits.swift` rejects ambiguous, mixed and oversized entries, preserves leading zeros and rejects duplicate submissions. The initial two source tests failed. All four portable XCTests passed with Swift 6.2.3. Swift syntax and 183 repository tests passed. The simulator capture suite includes code entry in light, dark, narrow large type and authenticator mode. Codex should check the run on the PR and test a real Mail suggestion and native paste on a device. Delivery is a separate hosted Auth setting.

## 27 December 2026 — store capture and account refresh

Codex checked the [iPhone and iPad captures](https://github.com/nasrinaiv0/vayad/actions/runs/52036746981) from `aab867ed`. A replacement prompt covered the invoice, client and notices. The store test now asks to open the existing three-line invoice, checks that its contents remain and refuses an alert or covered pages. The customer confirmation when starting a new invoice is unchanged.

The greeting test now waits for the background plan check before closing the browser. A local 300 ms delay reproduced the disposed response [seen in CI](https://github.com/nasrinaiv0/vayad/actions/runs/52037737060/job/160899034999). Four delayed repetitions passed with the change. TypeScript and the 13 store checks passed. The separate artwork freshness check still needs the new captures and visual inspection. See the PR for the exact revision and run results. No production code, migration, deployment or signing change in this checkpoint.

## 28 December 2026 — recoverable deletion

Codex added CI for the recovery upgrade, concurrency and least-privilege worker tests plus eight recovery screenshot fixtures. A fresh install, restored upgrade and proposal-first upgrade passed PostgreSQL 17.12 including 16 preflight checks. The worker itself and web flow remain pending.

Codex implemented the PostgreSQL schedule, reactivation and erasure contracts plus Apple settings, pending-account gating and export cancellation. [Recovery handoff](account-recovery-handoff.md) records the isolated tests, remaining clients, worker and release safeguards. This checkpoint is incomplete and has no live effect.

## 20 December 2026 — source and database verification

Independent audit36 review of d12f1ea identified untrusted Git rewrites, duplicate or conflicting flags and stale export wrappers. Codex reproduced eight response or ref failures plus a stale wrapper. The tool now verifies the public GitHub main ref directly and checks schemas precisely. The read-only SQL pins both function bodies, safe search paths and privileges. Checks passed with PR 35 on clean and restored synthetic databases. The 019 baseline failed every required flag as expected. 21 repository tests, 388 API tests, OpenAPI, mypy and Ruff passed on the integrated mail branch. No deployment or remote SQL.

## 19 December · REL1 and native asset preflight

Before commit and draft PR, Codex on codex/release-evidence from 6814b31. Add [controlled release checks](controlled-release.md), draft DB contract, [market review](market-release-evidence.md), Git revision response header and full membership prerequisite for mail availability. Verify pinned 1024 Apple and 512 Play PNG dimensions during packaging without changing assets. 17 unittest, 381 pytest (two warnings), strict mypy, Ruff and OpenAPI drift passed. Real metadata checks failed all four criteria as expected on hosted 019. New candidate clean and restored databases passed. No provider connections, migrations, deployment or native binaries. Verify independently before release.

Before #36 follow-up commit, Codex on 812480a. Require the #35 verified export projection in the compatibility check. Hosted and synthetic 019 fail all four checks. Older candidate before PRIV1 fails the export check. Clean and restored 019 with 3c9599d pass all four. Static Apple/Android identifier, privacy manifest, entitlement and transport preflight tests now join the icon tests. 19 unittest cases passed. No device or SDK build claimed. Move the early progress note away from the #35 append point.

> **Owner decision, 13 December 2026.** Codex owns all Vayad implementation,
> including every responsibility previously assigned to Claude. This covers
> web, Apple and Android UI, design, motion, performance, testing, debugging,
> engineering, documentation and remaining work. No Claude or Opus session
> is required. Historical assignments and model requirements are superseded.
> Independent review, security and release approvals remain separate.
> See the [responsibility charter](../../AGENTS.md) and [current work record](claude-completion-record.md#13-december--codex-implementation-ownership).

The following baseline records earlier implementation and test evidence.

Owner directive "Master frontend engineering, completion and production readiness" (8 December 2026).
This section preserves the original Claude execution record. It records what is verified, what is only
implemented, and what is blocked, with the accountable owner. A requirement is **not** complete because
code exists: each "verified" row names its evidence.

- **Executor:** Claude Code, configured and last served model `claude-opus-5-5` (Opus 5.5), session
  `session_01CZKR1RzmF37Vo7T2ziL9YX`. No other model is claimed.
- **Baseline:** `main` at `3675123652dadb5b34629d6a3d227ca5670bdd26` (merge of PR #20, which carried all twelve
  open draft PRs). Exact-head CI on that commit: Invoice foundation `verify` and `draft-isolation` passed
  ([run 47964722912](https://github.com/nasrinaiv0/vayad/actions/runs/47964722912)).
- **Branch:** `claude/final-frontend-production-readiness`. Draft PR only; no merge, deploy, migration,
  provider activation, signing or publication is part of this work.
- **Deployment safeguard checked before pushing:** `vercel.json` sets `git.deploymentEnabled: false`, so a push
  uses the Git deployment exclusion. On 8 December, the production alias resolved to a separately deployed
  frontend-branch commit `ca92449d0f8fb156e192131db9e66102deede289`. The register tracks source and release evidence
  independently.
- **Duplicate-engine note:** Codex implemented the complete-draft web integration on PR #20 in parallel with
  Claude's branch `claude/complete-draft-integration` (`a986ce8`). Only Codex's version was merged; Claude's
  branch is retained, unmerged, as a reference so the app keeps one draft-cloud engine.

## Status key

`Verified` (evidence named) · `Implemented, unverified` · `Partial` · `Missing` · `Blocked: backend` ·
`Blocked: owner` · `Blocked: infrastructure`

## 19 December · authentication and mailbox returns

Before commit and draft PR, Codex from 6814b31 adapted the unmerged sign-in parser and fixtures in 6d73a2a. Changes cover account/privateWorkspace, signInReturn, Landing, App, mailReturn and browser tests. Scrub duplicate, malformed or unexpected callback credentials before exchange. Never echo provider text. Reject ambiguous mailbox completions. Preserve PKCE and manual email-code recovery, older expired-link navigation and the five destinations.

Typecheck and production build passed. 46 focused callback, onboarding-hardening and mail tests passed before the layout adjustment. A separate final run on alternate loopback ports passed 45 of 46. The original onboarding assertion expected port 4173 and received the actual alternate origin on 4273. Keep the original check and require a standard-port rerun. Chromium captured the synthetic cancellation screen before and after at all ten requested widths, light larger text and dark standard text, reduced motion, no main horizontal overflow. Single-pass dev-server lab medians for LCP were 1520 and 1598 ms. Maximum observed layout shift decreased from 0.06074 to 0.00031 by rendering the resolved notice on the first layout. 19/20 at or below 2.5 s in each run. No field, INP or full visual acceptance claim. Runtime captures supplied privately. Independent review, real-device provider verification, Apple service configuration, MFA recovery and release approval outstanding. No deployment.

## Baseline checks on `3675123` (local, this session)

| Check | Result |
| --- | --- |
| `npm ci --ignore-scripts` | passed |
| `npm run typecheck` | passed |
| `uv run --locked pytest -q` | 198 passed |
| `uv run --locked mypy` | no issues in 52 source files |
| `uv run --locked ruff check services/api` | all checks passed |
| `npm audit` | 0 vulnerabilities |
| Design references `tools/recover-design-references.py --verify-only --require-approved` | approved 90/90, inventory 94/94, invalid 0 (private PNGs stay git-ignored, never committed) |

## Screen families (13 approved)

See [visual acceptance](#visual-acceptance) for the per-viewport/theme evidence.

| # | Screen | Route | Status | Notes |
| --- | --- | --- | --- | --- |
| 1 | Home dashboard | `#home` | Implemented, sweep-verified | Sample data is labelled fictional; personal workspace shows honest empty state when no live aggregates exist (Codex aggregate API pending for live figures). |
| 2 | Invoice list | `#invoices` | Implemented, sweep-verified | Saved private drafts list, legacy label, pagination by API. |
| 3 | Invoice details | `#invoices/{id}` | Implemented, sweep-verified | Payment, delivery and automation evidence are separated; print is labelled "Save as PDF or print". |
| 4 | Invoice editor | `#invoices/new` | Implemented (Codex integration), browser-tested | Complete drafts, retry with same UUID, conflicts, legacy, deletion covered by `complete-draft-cloud.spec.ts`. Hosted acceptance: Blocked: backend/owner (migrations). |
| 5 | Template library | `#templates` | Implemented, sweep-verified | Free/premium filter; premium not unlocked client-side. |
| 6 | Template preview | `#templates` (sheet) | Implemented, sweep-verified | Server-rendered sample PDF. |
| 7 | Client directory | `#clients` | Implemented, sweep-verified | Guest sign-in prompt; private contacts by RLS. |
| 8 | Client details | `#clients/{id}` | Implemented, sweep-verified | Activity with certainty labels. |
| 9 | Settings | `#settings[/section]` | Implemented, sweep-verified | See Settings below. |
| 10 | Help and support | `#help` | Implemented, sweep-verified | |
| 11 | Account switcher | dialog | Implemented, sweep-verified | |
| 12 | Share panel | dialog | **Repaired in this branch** | See §10 below. |
| 13 | Aries assistant | dialog | **Repaired in this branch** | Titled "Aries assistant"; rule-based and offline, never presented as an AI model. |
| — | Settings (41 panels) | `#settings/*` | **Reviewed panel by panel and repaired in this branch** | See [Settings UX pass](#settings-ux-pass-owner-review-8-december). |
| — | Sign-in sheet | dialog | **Repaired in this branch** | Failure explained beside the field and button, field marked invalid, cleared on edit. |

## Directive requirements

| § | Requirement | Status | Evidence / dependency |
| --- | --- | --- | --- |
| 8 | Home with honest aggregates | Partial | Sample workspace is fictional and isolated; live personal aggregates need an approved aggregate API (Blocked: backend). |
| 9 | Complete-draft round trip, retry, conflicts, legacy, deletion | Implemented (Codex), browser-tested | `complete-draft-cloud.spec.ts`; hosted two-account acceptance Blocked: backend/owner (complete-draft storage proposal not applied). |
| 10 | Truthful sharing, real PDF, safe file names, Telegram domain | **Verified in this branch** | Primary action is "Save as PDF or print"; page title set to sanitized file name only during printing; text destinations labelled as summaries; DOCX/PNG/XLSX no longer advertised; Telegram uses the page origin, not the unverified `vayad.app`. Test: `workspace-tools.spec.ts`. A generated PDF *file* for native share needs a server renderer that accepts the complete draft (current `draft.pdf` is ASCII-only, single tax rate, no discounts): Blocked: backend. |
| 10 | 50-line multi-page print | Verified (Codex) | `print-estimate.spec.ts`. |
| 11 | Priority template acceptance (30) | Partial | Catalog and previews exist; per-template visual/licensing/entitlement acceptance not yet recorded. Entitlements: Blocked: backend. |
| 12 | Payment QR experience | Blocked: backend | No released payment-link/QR contract. UI must not build QR from client guesses; nothing added. |
| 13 | Aries assistant | **Implemented and tested (owner-approved, 8 Dec)** | `POST /api/v1/assistant/propose`: verified session required; only message, home currency and date sent through zero-retention OpenRouter routing; closed-schema validation; 401/429/503 fall back to the on-device suggestion; drafts open only on "Review draft". Tests: `test_assistant.py` (14), `assistant-live.spec.ts` (3). Owner approved Claude building this normally-Codex endpoint; Codex security review requested. |
| 14 | Automation studio, dry run, disabled activation | Verified | `autopilot.spec.ts` dry run; "Approve & enable" stays disabled until providers/workers are accepted (Blocked: backend/owner). |
| 15 | Auth and onboarding | Verified (synthetic) | OTP, errors, expiry, auto-submit, celebration, MFA challenge covered by `onboarding*.spec.ts`, `account-mfa.spec.ts`. Hosted Google/Apple/MFA: Blocked: owner (provider configuration, test accounts). |
| 16 | Settings truthfulness | Verified | Locked notifications, review-draft policies, privacy request states (`settings*.spec.ts`). |
| 17 | Internationalization | Partial | Shared market catalog (249/184/178), locale-aware formatting, currency precision. User-entered RTL text now renders in its own direction (this branch). Translated UI and RTL layout mirroring: Blocked: owner (no approved translations; app text is English). |
| 18 | Apple UX | Blocked: infrastructure | No macOS/Xcode runner in this environment; SwiftUI parity unverified. |
| 19 | Android UX | Blocked: infrastructure | Android SDK unavailable here; device rendering unverified. |
| 20 | Motion | Implemented, partially verified | Reduced motion honoured (sweep runs with `reducedMotion: reduce`); frame-pacing profile on device pending. |
| 21 | Performance | See [performance](#performance) | Lab only; no field data exists. |
| 22 | Accessibility and responsive | See [visual acceptance](#visual-acceptance) | |
| 22 | Safe areas on notched devices | **Repaired in this branch** | `viewport-fit=cover` added; every edge already pads with `env(safe-area-inset-*)`, which previously evaluated to 0 on iOS Safari and Android edge-to-edge. |
| 26 | Independent review | Pending | See [independent review](#independent-review). |

## Settings UX pass (owner review, 8 December)

Every settings panel was opened at 390 px in dark and light (42 captures each) before and after the
changes. Fixed in `e247809` and `66e2d37`:

| Finding | Fix |
| --- | --- |
| Select values ran under the iOS indicator ("Consulting & advisor…", owner screenshot) | Selects drawn consistently with reserved chevron space and an ellipsis (CSS gradients, CSP-safe) |
| Automated reminders: When/At/IF/THEN controls spilled past the card on phones | Single-column grids sized `minmax(0, 1fr)`; rules laid out as IF line, THEN line |
| Sign-in failure shown at the bottom of the sheet (owner screenshot) | Alert between the field and the button, `aria-invalid`, cleared on edit |
| Eight signed-out panels each phrased and sized their prompt differently | Shared `SignInPrompt`: what signing in unlocks, why, one primary action |
| Country, language, currency: a search box filtering a native dropdown | One field each opening a searchable sheet (`SearchPicker`), same bundled catalog |
| Raw "Choose File / No file chosen" inputs | `FilePicker` button that shows the chosen file name and keeps keyboard focus |
| Unlabelled segmented controls; untitled export cards | Visible titles (Theme, Text size, Typeface, Draft backup, This device) |
| "0.0 KB" storage; "accepted by fake" in activity | "Less than 1 KB"; internal adapter name shown as "the sample email service" |
| Search field name included its clear button | Inputs named explicitly |

Evidence: `settings-ux.spec.ts` (5 regressions), updated `settings.spec.ts`, `header-navigation.spec.ts`.

## 19 December 2026 · BILL1 · Play test verification

Codex before commit on codex/play-sandbox-verification from 6814b31. [Google Play test purchase assessment](play-billing-sandbox.md) adds play_billing.py and a bounded HTTPS read in provider_http.py. Synthetic lifecycle tests cover monthly and annual plans, expiry, cancellation, grace, malformed responses and wrong account. 421 API tests passed with two warnings, 11 repository tests passed, strict mypy and Ruff passed. Independent review, real sandbox purchases, product configuration and store integration remain outstanding. No live entitlement or deployment.

## Visual acceptance

Sweep at `ccac515` (dev server, synthetic data, `reducedMotion: reduce`): 13 screen families × 6 viewports
(320, 390, 430, 834, 1440, 844×390 landscape) × light/dark = **156 captures**.

| Check | Result |
| --- | --- |
| Horizontal overflow | 0 of 156 |
| Runtime errors | 0 |
| axe WCAG 2.2 AA | Only `label-content-name-mismatch` (serious) on template tiles, Bill-to card, line rows: fixed in `94265aa`; now 0 in `accessibility-sweep.spec.ts` (22 cases) |
| Targets under 24 px | Only the visually hidden skip link (shown on focus) |
| Card-clipped overflow (not visible to the page check) | Automated reminders on phones: fixed in `e247809` |

Original-vs-runtime matrix: see [visual matrix](#original-vs-runtime-matrix). The 90 approved private references
are verified by SHA-256 and kept out of the repository; composites are reviewed locally only.

## Performance

Lab only (no field data exists). Production build served by `vite preview` with the same synthetic
Supabase settings, median of 5 runs, Chromium. Mobile profile: 390×844, 4× CPU throttle,
1.6 Mbps / 150 ms network. Desktop: 1440×1024, no throttling.

| Build | Profile | LCP | CLS | INP | Long tasks | First route change |
| --- | --- | --- | --- | --- | --- | --- |
| `main` 3675123 | Desktop | 332 ms | 0 | 96 ms | 0 | 113 ms |
| `main` 3675123 | Mobile | 2,452 ms | 0 | 168 ms | 4 (451 ms) | 304 ms |
| Route code-splitting + idle prefetch (experiment) | Desktop | 328 ms | 0 | 72 ms | 0 | 848 ms |
| Route code-splitting + idle prefetch (experiment) | Mobile | 2,688 ms | 0 | 96 ms | 6 (537 ms) | 587 ms |

The experiment cut the entry chunk from 675 kB to 587 kB (197 → 174 kB gzip) but made the first route
change slower (a lazy route suspends once even when prefetched) and the prefetch competed with mobile LCP.
**It was not adopted.** The entry chunk is dominated by `react-dom` and the Supabase browser client
(auth-js plus storage, realtime and functions clients the web app does not use). Deferring or slimming that
client is the measured lever and touches the authentication boundary, so it is recorded as Codex item C9.
Mobile LCP is within the 2.5 s target on this lab profile with little margin; field data is needed.

## Original-vs-runtime matrix

78 of 78 pairs captured at `66e2d37` (production build, synthetic data): 13 screens × mobile 390×844 /
tablet 834×1194 / desktop 1440×1024 × light/dark, each paired with its SHA-256-verified approved original.
Composites stay private (they contain the originals). Largest coarse differences, for human review first:
template preview and library in dark (the runtime shows light paper previews), invoice detail in dark, share
panel. These are triage scores, not acceptance; screen-by-screen visual sign-off remains with the reviewer.

## 19 December 2026 · MAIL1 · reconnect recovery

Codex on codex/atomic-mail-reconnect from 6814b31, before commit. [Mail safety](mail-reconnect-safety.md) records the failed PostgreSQL and identity tests, atomic repair, proof and remaining provider requirements. 387 API tests passed, strict mypy and Ruff passed. No change to scopes, deployments or live delivery. Independent review pending.

## Independent review

A separate Claude Opus 5.5 reviewer session (not the author) reviewed `3675123..339f561` with runtime checks.
Findings and resolution (`e7aa7f8`):

| Severity | Finding | Resolution |
| --- | --- | --- |
| Blocker | List share printed the selected preview, not the shared invoice | List share now opens the invoice to save it; regression test |
| Should-fix | Clause selects lost their chevron (views.css shorthand) | `background-color`; test asserts the gradient |
| Should-fix | Forced colours: no select indicator | Platform indicator restored under `forced-colors` |
| Should-fix | Provider and delivery errors marked the email field invalid | Only an invalid address does; provider errors sit by the provider buttons |
| Should-fix | Picker hid the current value and did not focus search | Current choice first, search focused, hint linked |
| Should-fix | Telegram shared localhost/preview hosts | Approved public address |
| Should-fix | Choice heading hidden; FilePicker showed rejected files; sheets ignored safe areas; ELSE IF collided at larger text | All fixed |
| Pre-existing | Invoice row menu items covered by the next row | Open row stacks above |
| Nits | File name sanitising, print title restore, SignInPrompt labelling | Fixed; `activityText` kept as a temporary map (C10) |

Codex reviewed the assistant and identity fallback source at `60a8ddc65a785e8daec9214739a671714034fe38`. The fallback accepts a
publishable key only for the configured issuer project. Hosted identity acceptance remains C2.
The assistant sends the submitted text to the model provider and uses an in-memory limiter per server
instance. A typed message can contain customer names and invoice amounts. The remaining review gates
are C7, C12 and C13. This was a read-only source review.
[Assistant payload and limiter](https://github.com/nasrinaiv0/vayad/blob/60a8ddc65a785e8daec9214739a671714034fe38/services/api/assistant.py#L98-L140)
[Identity fallback](https://github.com/nasrinaiv0/vayad/blob/60a8ddc65a785e8daec9214739a671714034fe38/services/api/auth.py#L85-L104)

## Current frontend handoff (8 December)

Update this section in the same checkpoint as the related implementation, test result or dependency.
Include the current PR and exact tested commit, actual review evidence, and the next accountable
owner. The shared workflow is tracked in [PR #21](https://github.com/nasrinaiv0/vayad/pull/21).

| Owner | Status and remaining work | Acceptance and evidence |
| --- | --- | --- |
| Claude Opus | Premium Settings page implemented as an offer preview. Prices, authorized checkout and entitlement-backed access are pending product and backend decisions. | The route and responsive accessibility cases are in [the Premium test](https://github.com/nasrinaiv0/vayad/blob/60a8ddc65a785e8daec9214739a671714034fe38/apps/web/tests/premium.spec.ts). Check the exact PR head and keep the preview accurate until billing and entitlements are approved and verified. |
| Claude Opus | Group Invoice Collection integration is pending for React and native presentation. | Consume the existing scope, dry-run and client checkpoint contracts. Verify permissions, loading and failure states, duplicate-free history and accessible controls. Backend checks passed on `0f26742`. [Backend handoff](https://github.com/nasrinaiv0/vayad/pull/24) · [Exact-head backend CI](https://github.com/nasrinaiv0/vayad/actions/runs/47979243390) |
| Claude Opus | Review any remaining draft recovery and saved-state improvements from the parallel reference. “Restore my edits” is still pending in the active editor. | Reconcile useful cases with the single existing cloud-draft implementation and test retry, conflict and account-switch behavior. [Reference PR #23](https://github.com/nasrinaiv0/vayad/pull/23) · [Active editor](https://github.com/nasrinaiv0/vayad/blob/60a8ddc65a785e8daec9214739a671714034fe38/apps/web/src/features/invoices/InvoiceEditor.tsx) |
| Claude Opus and independent reviewers | Final screen-by-screen visual acceptance, priority template acceptance, and device motion checks are pending. | Record screen, theme, viewport or device, rendered evidence, and reviewer verdict. Keep private originals in approved storage. See the visual acceptance matrix and review sections above. |
| Claude Opus and owner | Translated interface copy and RTL layout mirroring await approved translations. Native visual acceptance requires builds and devices. | Verify approved copy, layout and accessibility on the supported platforms. Record separate Codex build evidence and Claude UI acceptance. |
| Codex, then Claude Opus | Aries privacy and durable quota controls are open backend dependencies. | Verify approved data minimization and shared spending controls before recording end-to-end acceptance. Claude then verifies consent and on-device fallback in the UI. See C7, C12 and C13. |

## Codex dependency register

Actionable items for Codex are maintained in [codex-handoff.md](codex-handoff.md) (CX1–CX12), updated with every related change.

| ID | Severity | Dependency | Affected frontend | Customer consequence | Acceptance |
| --- | --- | --- | --- | --- | --- |
| C1 | P0 | Apply and verify migrations 010–016 and the complete-draft storage proposal in an approved rollout | Editor, invoice list, export, recurring drafts | Cloud save of complete drafts unavailable in production (capability flag off) | Hosted two-account round trip of every field, retry, conflict and deletion |
| C2 | P0 | Hosted identity acceptance (OTP/magic link, Google/Apple PKCE, MFA, revocation) | Account dialog, onboarding, MFA settings | Unverified sign-in paths in production | Two approved accounts, recorded evidence |
| C3 | P1 | Complete-draft file export contract available | Share panel, editor and native share | Browser print remains available. The template API can render and download canonical drafts with exact totals. | Integrate the [PDF response and fallback](complete-draft-handoff.md#complete-draft-pdf-download) and test secure native sharing. |
| C4 | P1 | Payment link/QR contract and provider acceptance | Invoice details, share, premium templates | No payment QR on invoices | Server-generated destination, status from verified ledger only |
| C5 | P2 | Personal draft dashboard contract available | Home | The [private summary](complete-draft-handoff.md#personal-home-summary) reports provisional amounts by currency and legacy counts with the feature off by default. | Adopt the typed response and verify current-session, empty, oversized, revoked and currency states after the approved SQL rollout. |
| C6 | P2 | Template entitlements | Template library | Premium designs preview-only | Server entitlement check |
| C7 | P2 | Provider and fallback acceptance for the model-backed assistant | Aries assistant | On-device rules are the fallback when the model service is unavailable | Approved provider routing and consent, plus confirmed privacy and quota controls from C12 and C13 |
| C8 | P1 | Main branch protection | Repository | Unreviewed pushes possible | Required checks on `main` |
| C9 | P2 | Defer or slim the Supabase browser client (unused storage/realtime/functions; auth-js 430 kB source) | Startup, every screen | Mobile LCP has little margin under 2.5 s | Smaller entry chunk without changing session security; re-measure LCP |
| C10 | P3 | Implemented and tested in the sample engine | Automation history, client activity | New summaries say "the sample email service". The existing UI mapping covers historical activity. | Confirm the label in automation history with the sample fixture. |
| C12 | P1 | Shared AI quota operator acceptance | Aries assistant and premium design | The candidate uses the same PostgreSQL account and daily attempt quotas and circuit for both. Receipt-backed race passed on synthetic 009 restore. | Approve a conservative cost ceiling, verify provider budget alerts and require quota readiness before activation. |
| C13 | P0 | Independent and hosted acceptance of assistant privacy fix | Aries prompt submission | The PR candidate defaults provider help off and sends static help text only when enabled. Live alias acceptance and frontend notice updates are pending. | Independently verify the egress tests and live source; complete the [Claude handoff](claude-execution-handoff.md) with current privacy copy and on-device draft UX. |
| C14 | P1 (owner) | Correct `VAYAD_SUPABASE_PUBLISHABLE_KEY` in Vercel (it holds an image URL); rename `VAYAD_OPENROUTER_MODEL` to `VAYAD_OPENROUTER_MODELS` or remove it | Backend identity | Fallback covers it today | Variable holds the `sb_publishable_…` key |
| C11 | P0 (owner) | Production sign-in email delivery: the owner's device showed "We can't send sign-in emails right now" (Supabase `unexpected_failure`/SMTP class) | Sign-in | Email sign-in fails in production | Supabase Auth logs and SMTP settings checked; code arrives |

## Owner authorization required

Production deployment or promotion; production migrations; live email, payments or paid AI; hosted test accounts
for identity acceptance; native signing and store publication; approval of translated interface copy; any
public use of the private design references.

## GO / NO-GO (this branch)

| Release | Decision | Reason |
| --- | --- | --- |
| Draft-only web | NO-GO pending hosted acceptance and independent review | Verify C1 and C2 for the intended scope. Any enabled model-backed assistant also requires C7, C12 and C13. |
| Full financial web | NO-GO | C1–C4, qualified Philippine tax/legal review, provider and worker acceptance. |
| Apple | NO-GO | No Xcode build or device evidence in this environment. |
| Android | NO-GO | No SDK build or device evidence in this environment. |

## Owner-approved Automation destination — 2026-12-09

**21 December update.** Codex added the [Apple reminder preview](apple-reminders.md) in #44. Local checks covered 26 portable Swift tests. [Xcode verification](https://github.com/nasrinaiv0/vayad/actions/runs/50864609024) passed the iOS Simulator and Mac type checks and 2,307 service comparisons on `0aa2a47`. Follow the guide for source review findings, pending platform checks and the exact command.

**21 December 2026 — Exact reminder balances.** Codex found nine failing currencies when testing #44 with the new #43 currency catalog. ReminderTrial now derives integer minor units from localized decimal digits, without rounding or grouping. The checked draft balance and the scenario sheet use the same conversion. The command-line probe includes the bundled catalog when present. Standalone and combined portable runs each passed 14 tests and 2,307 Swift/Python scheduler comparisons, including missed runs. The independent accounting_review session also compared 825 Python totals with the updated Apple sources. CI and final independent release review remain separate.

The active contract is **Home → Invoices → Templates → Automation → Clients**.
The existing Claude Opus code remains the UI baseline. Implement five-tab alignment,
direct and legacy Settings routing, and the existing Automation Studio integration
using the [execution handoff](claude-execution-handoff.md#p1--group-invoice-collection).
An authorized Claude Opus session and separate visual acceptance are pending.

## 12 December 2026 · Owner reassignment and implementation plan

The owner reassigned all Claude responsibilities for this work to Codex (GPT-6).
This takes precedence over the earlier Opus requirement. Use branch
`codex/vayad-experience` from #24 `553aa135f4dd13eb7843d98300debe6fba663c9c`,
which includes #22 `79fb55508b52341fb4ccb055209fa92fb84686cd` and the required
generated group API types. Keep #22 and #24 independently reviewable. Git deployments
are disabled. Independent visual, security and qualified Philippine legal review are pending.

1. Reproduce the intro race and check baseline screens in isolated Chromium.
2. Improve guest landing, passwordless sign-in, motion and loading in apps/web.
3. Connect policy navigation and Settings, promote Automation into the shell,
   add contextual workflow editing, and preserve existing preview and dry run.
4. Measure production bundles. Run strict type checking, browser journeys,
   keyboard, accessibility, narrow and wide, light and dark screenshot checks.
   Keep private references out of Git. Verify server contracts with synthetic data.
5. Guard against stale sessions, unintended provider activity, incorrect claims
   about legal status, and lost draft state. No live action or release.

## Experience checkpoint

Codex (GPT-6) implemented the owner’s 12 December request in the existing React
app. The PR records the exact pushed commit, check results and CI links. This
entry supersedes older status rows for the paths below. #24 supplies the group
API and contains the #22 UI baseline. Neither ancestor was rewritten.

| Area | Implementation and local evidence | Remaining acceptance and owner |
| --- | --- | --- |
| Entry and sign-in | `#start` for a guest with demo disabled, direct `#signin`, guarded draft replacement, account sheet and standalone passwordless form. `experience.spec.ts` checks legal reading without losing form data. `onboarding.spec.ts` covers provider redirect construction and email code through onboarding. | Owner and Codex need a configured staging identity for real provider returns. Fixtures send no email. |
| Settings and policy reader | Search, four category shortcuts, wider two-column layout, section anchors and links from the public pages. Terms, Privacy and Retention display the server version and review status. | Owner, privacy officer and Philippine counsel must verify operator details, contacts, retention and disclosures under the [market review](settings-ph-release.md). Keep review labels and existing market restrictions until then. |
| Aries | `features/assistant` and Settings limit optional remote help to three generic topics with opt-in for the current signed-in session. Draft parsing stays local. Authoritative totals still use the totals service. `assistant-live.spec.ts` covers consent, model response shape and fallback. | Separate security reviewer to verify account boundaries and provider policy. No new provider configuration. |
| Navigation and Automation | Five tabs, deep links, legacy Settings editor, group steps, schedule, dry run, filtered business matches and history, role-aware sandbox controls and revision conflicts. `group-collection.spec.ts` uses synthetic identities and intercepted workspace requests. `experience.spec.ts` covers keyboard use and focus restoration. | Codex and owner must verify the [#24 service](group-invoice-collection.md) against a cleared staging workspace. The builder selects existing folders, client groups and sandbox senders. Creating folders or groups and connecting new providers remain separate. No live email or SMS activation. |
| Loading and motion | HTML loading state, route fallbacks, skippable cover during a delayed import, motion controls and deferred mascot rendering. `startup-and-onboarding-layout.spec.ts` holds the scene request open for tap and keyboard dismissal. | Independent reviewer to check motion, focus and contrast on real devices and compare runtime captures to the private references. |
| Apple and Android | `RootView.swift` adds the fifth destination. `SettingsView.swift` uses the group template in the existing native schedule preview. Android consumes the web shell. | Codex still needs Xcode and device validation for Apple, Android back and safe-area tests, and separate native parity work for the full group editor. This checkpoint has no signed build or native approval. |

### Local verification

- Production build and strict TypeScript passed. With the same build inputs,
  JavaScript in the entry and every module preload dropped from 680,717 to
  558,775 bytes. Gzip level 6 per file dropped from 197,282 to 165,832 bytes.
  This count excludes later route imports, fonts and images. It measures bundle
  size, not a device load time.
- Regenerated OpenAPI, web types and template tokens without drift. API tests
  passed (289), as did the 11 Python asset checks, 13 pose tracks, Ruff and mypy
  (69 files). npm audit reported zero vulnerabilities.
- Verified all 90 approved references and all 94 inventory files. Private artwork
  stays outside the commit. Review browser results and screenshots separately
  from human sign-off. The pull request is the current check log.
- No merge, deployment, provider activation, database migration, real sign-in,
  notification, payment, signing or store submission was performed.

### Follow-up from screenshot review

The 144 Chromium captures on `692f23c998897a4dbee5a62496ca575b7006e96d`
showed the email resend timer starting at `0:60`. Codex corrected the
minutes and seconds in `features/account/EmailCode.tsx` without changing the
60-second interval. The new fixed-clock test in `onboarding-hardening.spec.ts`
passes at 1:00, 0:59, 0:01 and expiry. The existing paste and sign-in test
also passed. The first browser run passed 174 tests. The PR records the
expanded suite and updated screenshots for the revised commit.

Local compiled builds with demo fixtures off passed guest entry, editor,
four-step schedule and legal navigation checks, both with sign-in disabled
and with a simulated provider. The latter retained a partial code while
reading Terms. An additional local test with an intercepted sandbox API
verified cancellation and distinct command IDs for approval, pause, resume
and stop. Hosted behavior and independent acceptance remain open.

## 12 December 2026 · Customer journey follow-up

The owner asked Codex (GPT-6) to improve feature placement across Vayad. Continue
on the existing draft PR #26, starting from verified head
`3b2d189e03069d2336cc92d1511cd9e4e4f3921d`. Both baseline CI workflows passed.
All 94 local reference files were verified. Git deployments remain disabled.

1. Audit the rendered phone and desktop views. Keep the five destinations, the
   composer and the established visual system. Focus on starting or continuing
   invoices, following up on balances and finding common tools.
2. Add journey tests and improve Home, list and detail navigation, global
   search, client-to-invoice entry, the template gallery and preview placement.
   Preserve server totals, account isolation, explicit draft replacement,
   template access and disabled live actions. The initial UI work left the API
   and database unchanged. See below for the later draft contract extension.
3. Check narrow, landscape and wide views, both themes, keyboard and touch
   use, browser history, account changes, production builds and exact-head CI.
   Use isolated fixtures only. Keep rendered evidence outside Git. Separate
   release review, owner approval and native validation remain outstanding.

The owner also requested an improved startup and no clipped, overlapping or
overlaid content. Replace the old dock-behind-content and layered startup
visual requirements. Check initial HTML, waiting, motion, reduced motion,
keyboard, enlarged text, onboarding, form actions, sign-in feedback, menus,
template previews and active document screens. Separate chrome from the
scrollable document. Keep accessible focus boundaries for explicit actions.

### Web implementation and review

- Home prioritizes starting an invoice, returning to the current draft and
  finding clients. The sample balance cards open issued, outstanding and
  overdue records. The server supplies amounts and payment facts. Partial
  and overdue can both apply. Active clients opens the sample directory.
- Only allowlisted statuses go into the route. Search text, range, selection
  and sorting stay in memory for the return from invoice detail. A global
  shortcut starts fresh. Saved contact actions populate the client name only.
  Draft replacement still needs confirmation. Personal and sample views are
  separate, including direct URLs.
- The opening state replaces the app while it is active. The logo, mascot,
  progress indicator and Skip button have separate space. The illustration is
  optional and cannot delay dismissal. Device or app reduced motion skips it.
  The composer, dock, menus, onboarding controls and sign-in feedback now
  occupy layout space. Explicit dialogs still use native focus management and
  Escape with an opaque canvas. Content scrolls inside the available height.
- Phone previews, template navigation, landing, sign-in, settings categories,
  policy navigation and reminder setup adapt to smaller windows and larger
  text. Tall and compact layouts trade some first-screen density for readable
  labels and complete controls. No authentication, payment, legal document
  substance, infrastructure or database contracts changed.

An independent code pass identified stale filters, workspace navigation,
action feedback and short-screen layout issues. These were addressed before
handoff. Local checks included the production build and strict TypeScript,
the 13 pose tracks, a clean npm audit, 47 focused browser checks, and four
follow-up checks for the final layout changes. The full run exposed an
incorrect overlap assertion against a hidden element, corrected to measure
visible rectangles, and a timing issue during concurrent capture. The local
verification record below supersedes the earlier test counts.
Physical devices, hosted identity verification, qualified policy review and
owner release approval remain separate.

### Typography and control density

The owner subsequently requested smaller responsive type, fewer buttons and
consistent actions. Keep legibility floors, browser zoom, explicit text-size
preferences and touch targets. Test short and narrow screens, invoice
filtering, keyboard use, navigation and loading again. Consolidate secondary
controls and keep a single primary task on each screen. The intended handoff
is now local, with a patch based on the existing draft head. Automatic review
stopped publication during Git tree preparation. No GitHub commit, branch
update, PR update, CI result or deployment is claimed for this work.

On 13 December the resumed review confirmed the same draft head. The first
full run had 197 passes. Extend the button cleanup to Templates and Share.
Use one tier selector, explain premium preview access inline and show native
sharing only on supported devices. Verify the filter, sample downloads,
preview-only access, both sharing capabilities, keyboard use and wrapping
with local fixtures. No change to entitlements or delivery behavior.

### 13 December owner extensions

Codex owns this local update to Premium, Templates, draft snapshots, web and
native app materials. Bring plan choices into the first screen, fade the
decorative background independently of text, respect motion and transparency
preferences, and keep billing unavailable. Use local glass on web and the
Capacitor build and native iOS materials on Apple systems. Remove unnecessary
borders and cap needed custom UI lines at 0.25 while preserving focus cues.
Preserve original assets. Keep the concept sheet outside Git.

The primary free template action now targets an invoice and a schedule. Test
verified workspace authorization, draft replacement, the optional free catalog
reference on saved drafts, preview and print, the email timing preview and
existing recurring draft workflow. The product remains draft-only. This
change does not authorize live email, issuance, billing, repository publication
or deployment. Use local mock identities, API tests and browser captures.

The owner subsequently chose Dispatch (02) and supplied the hard offset
reference. Use a solid white paper plane over an offset yellow copy on a
dark ground for the web and packaged Android interface. Keep the original
store kit intact. Add finite flight and folding feedback for startup, draft
storage, draft resumption and the composer. Use system motion preferences
on Apple platforms. Never treat an animation as evidence of email delivery.


### Local verification and release decision

**Hold production.** Codex prepared a local follow-up to draft PR #26.
The work covers the web UI, the packaged web assets for Android, Apple
source and a compatible draft contract extension. The release review and
screen gallery identify the exact local revision. No hosted CI run or
deployment covers this revision. The earlier attempt to publish stopped
during Git tree preparation. Some code and test objects reached GitHub
without a commit or branch update.

- A verified customer can choose **Use for invoice** on a free design.
  The optional `presentation.catalog_template` field holds a validated free
  ID and orientation. It cannot coexist with a custom design. The API,
  OpenAPI contract and web types changed together. No migration was needed.
  Existing drafts remain readable. Deploy compatible readers before writers
  and preserve that support on rollback after saving the new field.
- The email panel sends only timing inputs to the preview service. It
  cannot enqueue or send mail. Recurring work uses a complete draft saved
  in the private workspace when the service is configured. Copies need
  review. No change to server totals, issuance, payments or entitlements.
- On web and Android the selected plan uses the requested glass settings
  with local SVG and CSS. The page keeps its existing content security
  policy and loads no third-party demo script. Apple uses system materials.
  The Dispatch icon uses a hard yellow offset. Reduced motion preserves
  status text and a static folder. Storage errors remove save confirmation.
- The production web build and strict TypeScript passed. All 122 original
  files and 13 mascot animation tracks passed verification. The packaged
  Android web icon matched the web build byte for byte. The original
  Android launcher image also matched its source. Native app compilation
  and physical device testing remain outstanding.
- Local checks passed for 292 API tests, 11 project tests, Ruff, strict
  mypy, contract regeneration, isolated database migrations, restore,
  tenant boundaries and concurrency. Two workers generated a single
  recurring copy with the correct template, orientation and amount.
  These checks used disposable data and simulated providers.
- The Chromium review covered 33 screens and states at three viewport
  sizes in both themes. All 198 captures passed the horizontal overflow
  check. A separate phone recording shows the mocked sign-in, invoice,
  schedule preview and plan selection. Visual evidence is outside Git.
- The complete browser run passed all 204 checks on this first revision.
  This is the baseline for the owner's subsequent request for softer
  typography, refreshed icons and motion. A further pass will check the
  revised design, accessibility preferences and phone layouts.

### 13 December · Type, icons and motion

The owner asked Codex to soften typography and improve icons, effects and
interactions throughout Vayad. Start from local revision `58e515b`.
Retain Nunito and system font choice, readable financial amounts, the
Dispatch offset, touch targets and visible focus. Keep the original
icon-only dock and add distinct motion for each destination, as the
owner clarified in the latest screenshot. Tune motion in
the shell, controls and state changes. Respect system and app accessibility
preferences. Check phone and tablet layouts, both themes and native source.
No new network assets, business logic or deployment changes are planned.


The owner additionally requested simpler buttons, fewer arrows, a new
sign-in layout and a looping automation illustration in place of the OTP
envelope. Preserve provider choices, verification, resend limits, one-time
code autofill and draft isolation. Verify keyboard focus after editing an
address, pause and reduced motion, label fit and the original dock shape.

The owner has since requested Three.js for a continuously looping paper
plane. Use a locally bundled renderer only on the email code step. Keep
the explanation, pause control, an explicit play choice for reduced
motion, and an independent sign-in form. Test the actual trajectory
through the four stops, its return and the form at multiple sizes.

### 13 December · Codex implementation ownership

The owner assigned all remaining Claude responsibilities to Codex. Keep the
historical filenames and earlier evidence. Align the active charter, README,
execution instructions, frontend quality rules and handoff queue with this
decision. Independent review and production approvals remain separate.

The local base is `58e515b` on `codex/vayad-experience`. In addition to the
motion and control work above, complete the following against existing contracts.

- Recover unsaved invoice edits after a revision conflict for the same owner.
  Require explicit review before a new write. Test stale sessions and recovery.
- Read provisional personal totals in Home when the verified account has the
  summary capability. Test separate currencies and switching accounts.
- Offer the supported draft PDF as a secondary web option. Keep print available.
  Check media type, authorization and unsupported layouts with synthetic data.
- Move the Apple sample PDF behind a template detail view. Keep design use and
  live actions subject to the existing session and entitlement boundaries.
- Test startup interception with both development and packaged JavaScript names.
  Rerun the affected browser, build, type and packaging checks locally.

Work stays local. These changes require no new provider access, schema migration
or elevation of a live capability. Hosted, native-device and release checks
remain open.

#### Implementation and evidence

Codex completed the local changes. The original five icon-only destinations
retain their shape and use separate tab animations. The sign-in form keeps
the email address when going back. Verification runs independently of the
paper plane and retains code autofill, resend timing and guest access.

The web and packaged Android code screen now loads Three.js on demand.
A folded white and gold mesh banks over Schedule, Invoice template, Client
and Email preview. The return curve closes the path. The renderer pauses
off screen and in hidden tabs, honors the app and device motion settings,
and supports manual playback. The four labels and the form work even if
the illustration cannot load. This demonstration never sends an invoice.

The draft comparison preserves local edits while showing the latest revision.
Both choices return keyboard focus to the result message. Restoring requires
a separate save against the latest predecessor. The Home summary uses the
private session and existing capability. Personal currency totals stay
separate. Supported signed-in web drafts offer an optional PDF under Share.
Closing Share cancels an outstanding request. Browser print remains available.
Apple template details use native layout sketches and offer a standard draft
without clearing edits. Applying a catalog design still needs web sign-in.

The production build, strict TypeScript and Android web asset comparison
passed. The entry and deferred flight scripts measured 86.33 and 45.97 kB
compressed. npm audit reported zero known vulnerabilities. The reference
verifier matched 90 approved originals and the full 94-file inventory.
Private originals stay outside Git.

Chromium passed all 215 tests in the main run. Two additional tests covered a
failed Three.js import and PDF cancellation. After the focus adjustment all
11 targeted tests passed, including both of those additions, for 217 distinct
tests across runs. The flight returned to Schedule after visiting all four
stops on a phone. All seven tested widths from 320 to 1440 pixels fit. The standalone
recording produced 304 distinct frames before returning to its first pose.
Local tests use simulated authentication and sample accounts.

The active charter and frontend instructions now cover all implementation.
No separate Claude session is needed. Native builds, hosted identity,
approved legal copy, live providers, billing, independent acceptance and
release authorization remain outstanding. The service still runs in
draft-only mode. The local release review records the commit and artifacts.

## 16 December 2026 · Settings integration for PR #32

Codex integrated 3eef149 with c2cdfdd. Settings retains grouped pages, weather opt-in, profile removal, keyboard support, plan checks on legacy links and grouped controls, and navigation back to the initiating page. Independent code review by settings_review identified disabled-feature, disclosure, focus, privacy, search and pending-write issues. Codex addressed these in the integration. Diagnostics omit the URL. Clearing local data cancels pending writes and warns about contacts. No API, subscription, deployment or schema change.

The local build passed. Of 99 targeted Chromium tests, 98 passed together and the diagnostics test had a locator mismatch. All four final regression checks including diagnostics then passed. Full CI and device checks are tracked separately. Earlier screenshots in the adaptation notes predate account integration.

GitHub [run 49700730488](https://github.com/nasrinaiv0/vayad/actions/runs/49700730488) identified two remaining storage checks. Restored the sign-out disclosure in DataPanels and checked that the scoped storage summary names contacts and bank information. The export test now reads the downloaded JSON to check current contacts are included and another account's contacts and draft are excluded. All 54 tests in the Settings, onboarding hardening and workspace tools suites passed after the fix, as did the production build. The independent follow-up review of 58e90d2 found no blocking issue. Check the latest workflow against the PR head before merge.

Integrated 37b598d's two revised storage assertions with the export checks and restored sign-out notice. All three affected cases passed together, including the storage scope and deletion tests. Codex will check the combined head on GitHub before merging.

## 17 December 2026 · Account and collection review

Codex reviewed PR #34 at a296136 after Settings merged. Its CI found one large-type overflow. The compact identity step now yields decorative space to the form and uses a shorter instruction. An independent source review also identified a draft-loss risk when identity checks time out. The resolver now distinguishes unavailable verification from explicit rejection. The session-dependent calculation and capability routes deny access with a retryable 503 on outages. Invalid credentials still receive 401. Web plan responses require verified identity. OpenAPI advertises bearer authentication, workspace and retry behavior. No new identity or commercial entitlement is granted.

With this change 362 API tests, 11 repository tests, Ruff, mypy and five focused browser tests passed. Disposable PostgreSQL 17 passed subscription access, archive and collection plan guard checks on a new database and a restored synthetic 019 baseline. No customer data or hosted schema changes were involved. The remaining review covers archived revisions, Apple catalog parity, CI and the combined candidate.

## 19 December · DB1–DB3 checkpoint

Before commit on codex/reconcile-release-safety. Codex extended the SQL preflight and checksum coverage, added quota row identity, corrected the pending Settings proposal and exercised active, revoked, Free and expired access after it. PostgreSQL 17.12 synthetic clean and 019 restore passed, as did the legacy 009 path using the local socket option. 12 unittest cases and immutable SQL checks passed. See [database evidence](database-reconciliation.md) and [open work](feature-completion-matrix.md). No hosted SQL changes, activation, UI change or independent review. Next verify missed-date review, auth recovery and release controls.

## 19 December · worker checkpoint

Before commit and draft PR, Codex on a6f45884f970ff120ab29805c0daa5da4c57d752. DB4 restricts worker roles, JOB1 routes missed discoveries to existing review holds. Full chain inventory now 36. [Isolated tests](production-release-evidence.md) passed for worker and DB scope. No UI change. Confirm overview holds on devices, independent review, production-volume plans, dedicated monitor, backup rehearsal and approval before any activation. No deployment.

## 19 December · PRIV1 checkpoint before commit

Codex on #35 ccce670. Protect the existing personal download in Settings after subscription enforcement. No UI or payload changes. The original error, scoped privilege change, tests and rollout restrictions are in [database reconciliation](database-reconciliation.md). PostgreSQL 17.12 synthetic 009, 019 and clean checks passed. Require independent review of owner filters and PostgREST cache acceptance before any execution. No activation.

## 20 December 2026 — preserve personal access and today’s invoices

Codex on 3c9599d. Independent database35 review identified a hidden Free export, unexpected execution grants and a backlog lock. Reproduced all three. Updated two proposed files and their hashes within this unmerged branch. Main history is unchanged. Free and paged download tests, clean and synthetic restored 019 PostgreSQL 17.12, role checks, ACL drift, locked backlog, replay, 380 API tests, 12 unit tests, type checks, Ruff and web build passed. See database-reconciliation.md.

## 17 December 2026 — PR #34 access, delivery and archive checks

Codex reconciled PR #34 at a296136 with main 42f4fd7. The web and Apple draft lists can reach older records. Earlier revisions open as separate copies on web. Conflicting archive writes reload the authoritative folder. Apple displays Standard and the eight current design previews. The public catalog remains readable during identity outages. Protected paths distinguish an unavailable verifier (503 with Retry-After) from a rejected session (401).

Independent Codex review sessions access_branch_review and pr34_review identified stale delivery and approval details, missed or late schedules, unreachable contacts, older archive pages and hidden recipients. Codex added regression tests and corrected the guards, preview and approval flows. The group confirmation lists the scope and sender and prevents approving unresolved choices. The eligibility worker never sends external email. The in-memory dispatch checks use synthetic providers.

Evidence includes 374 Python API tests, 11 repository tests, TypeScript, web build, Ruff, mypy, contract regeneration, pose checks and Swift syntax. Swift decoded the current service collection in an isolated Foundation harness. Disposable PostgreSQL 17 passed the three plan and archive suites on a clean database and restored synthetic 019. Freshly upgraded worker RPCs passed concurrent discovery, command replay, manager reassignment, folder changes and lifecycle checks. Hosted data, store signing, real mail and deployment are outside this checkpoint. See the PR for the exact head and CI status.

## 17 December 2026 — Welcome and local draft integration

Codex implemented the three-action landing screen, responsive header, animated invoice and paper plane, pause control and guest navigation in apps/web. The change uses the approved fox, isolates browser drafts under a local owner and keeps the private workspace behind authentication. TypeScript and 43 targeted browser cases passed on the pre-integration base c2cdfdd. No private references are included.

## 17 December 2026 — Reversals and recipient verification

The independent PR #34 recheck by Codex pr34_review found two additional defects in db7f02fc. Codex corrected stale sandbox recipient or sender readiness after failed lookups and stopped payment acknowledgments after refunds and disputes. Cases failed before each fix. With these changes 380 API tests, 11 group browser cases, TypeScript, Ruff and mypy passed. The independent reviewer accepted gated source integration with these changes. No live dispatch is authorized.

## 20 December 2026 — restrict Play test verification

Codex on 9d860ef. Independent review38 identified unguarded requests when environment details were missing and truncation at Google’s nanosecond boundaries. Both were reproduced locally with synthetic data. Guard the assessment and transport and compare each boundary at the first observable clock tick. Nine regression cases failed before the change. All 51 Play tests, mypy and Ruff passed.

## 20 December 2026 — mailbox readback rollback

Codex review of PR 39 at 20a09dc. The independent review39 session found no blocker in the atomic replacement and requested a failure after insertion. tools/verify_mail_connections.py now interrupts the final ready-row validation, then checks the previous credential from a separate connection and attempts a replay. A restored synthetic 019 on PostgreSQL 17.12, the mailbox proposals, concurrent refresh, 15 mail tests, mypy and Ruff passed. No provider communication or UI change.

## 20 December 2026 — reject mixed account and mailbox callbacks

Codex on e05211d. Independent reviewer review37 identified fragment mailbox fields, mixed callbacks, invalid code or state, missing browser verifier recovery and recurring notices. Added real fixture verifier and retry-through-logout coverage. Eleven tests failed first. On the stable tree all 56 sign-in, onboarding and mailbox tests passed with a production build and TypeScript. No live exchanges.

## 20 December 2026 — code entry feedback

The independent follow-up on fd30284 verified callback cleanup and found a stale alert when a new code was requested. Reproduced before the fix. The form now clears its old notice when the next attempt starts. The accessibility screenshot captures the settled frame. All 56 related browser tests and TypeScript passed.

## 17 December 2026 — Local-only estimate and storage checks

Codex integrated the reviewed PR #34 follow-up ca15a96. Account calculations still use the verified service. Signed-out local mode maintains a separate device draft and renders a provisional, display-only estimate. It cannot authorize a save, generate a PDF, issue an invoice, send mail or collect money. The Python contract test compares the BigInt presentation to Decimal output across all 165 supported currency precisions, including invalid and inclusive-tax inputs. Device exports and deletion are scoped by owner. A generation marker clears other local tabs and invalidates pending saves. Local Settings omit account actions. TypeScript, the calculation contract test and 44 browser cases passed.

## 20 December 2026 — privacy and deletion entry

Codex on 4e0d93b with main 6814b31. One versioned policy source in contracts/policies serves the API and accessible public pages for privacy, terms, retention, deletion and support. NasrinAI and support@nasrinai.com were supplied by the owner. The policies remain drafts. Public deletion verifies an existing account and MFA separately from plans and invoice access, then requires a second confirmation. Leaving a deletion request returns to Settings without onboarding. Tests first reproduced an interruption by profile setup and a block during a plan outage. 27 Chromium tests, five policy and guest API tests, mypy, Ruff, TypeScript and the build passed. Codex will integrate the pending callback review and check all three browser engines.

## 20 December 2026 — integrated recovery and local entry

Codex combined #37 f60322c with cba58d1. First web CI showed 358 passes and three return-path or sign-in failures. Keep the signed-out home and direct sign-in distinct. Deletion redirects stay in the verified deletion path even on link failure. Preserve email entry when a visitor opens policy details. Check the three failures, authenticated PKCE, confirmation and browser recovery again before acceptance.

## 20 December 2026 — integrate the verified account, export and readiness checks

Codex combined #35, #36, #37, #38 and #39 with the local entry work. Reproduced a Free account reaching sender setup before an export. The browser test declines setup as a new user would. Both clean and restored CI databases now run the release query with the drift cases from #36. The earlier local database rehearsal passed those cases. A focused run of 39 browser tests passed including public links, verification, Free export and keyboard navigation.

## 20 December 2026 — compact Settings and business details

Codex combined secondary navigation under Profile & plan, Automation & AI, and Privacy & security. The six local entries have no account controls. Free privacy tools remain accessible. Policy links stay visible on the index and support page. Sender name works locally and payment availability has a single source. A layout test reproduced clipped categories at 375 px before the sizing change. Four new browser cases now pass with 53 existing cases covering compact views, axe, keyboard, plans, providers, export and related routes. TypeScript passed. Reviewed runtime captures at phone and desktop widths.

## 20 December 2026 — automatic decorative motion

Codex removed play and pause buttons from the entry, sign-in background and the Three.js itinerary. Repeated motion follows the OS and app accessibility preferences. Hidden tabs and offscreen flight still suspend work. Mascot loops and plan lighting now repeat while present. Task feedback and real schedule controls keep their original meaning. No standalone video assets were present. Five new control checks failed before the change. The revised tests verify automatic motion, a full cycle, all four stops and static reduced motion.

## 20 December 2026 — readable Settings, storage and provider states

Codex put exports first, removed example buttons and repeated rows, clarified weather disclosure, shortened format notes and made the help shortcut focus support. Explicitly reject duplicate, misclassified and incomplete provider metadata, and refuse empty exports when reading storage fails. Six browser cases failed before correction. All six passed alongside 101 other checks including assisted keyboard access, the old mailbox navigation path and portal availability. TypeScript passed.

## 20 December 2026 — Respect device clearing and privacy choices

Independent review identified a stale guest write after clearing. Reproduced immediate draft, sender and contact restores with the storage event withheld. Capture a clear marker before restoration, check each immediate and pending write, and invalidate older writers before removing records. Guard signed-in clearing links, provide a non-destructive return from account deletion, show email-only recovery instructions and match the spoken and visual device setup to guest capabilities. Stop weather refresh on permission loss, or take one reading where permission monitoring is unavailable.

## 20 December 2026 — Vayad notices and Help Center

Owner confirmed the same officer and DPO mailbox as the supplied NasrinAI reference. Use Nasrin Abubakar and dpo@nasrinai.com alongside support@nasrinai.com. The postal contact added here was removed on 23 December 2026: the owner does not publish a physical address. Share version 2026-12-20-review.7 across the policy API, the web reader and five static pages. Rework help, colored tabs, numbered sections, narrow layouts, return navigation, large text and keyboard index. Bundled legal text can be read without a policy API request. Guest region controls do not query the account service. The policies remain review drafts.

## 20 December 2026 — Local storage recovery and motion checks

Codex addressed the independent review of PR #40 at 2d976d3. The first device write reserves space for a clear token. A refused token write preserves the active draft and saved records. Signed-in readers opening the public template shortcut stay in their authorized workspace. Updated the review documents with browser storage and native-session scope, preserved the print version and clarified the subscription requirement for automation. The sign-in test now verifies automatic motion, reduced motion, resumption and address preservation without a play or pause button.

## 20 December 2026 — Browser clearing and current exports

Codex addressed the second independent review of PR #40. The workspace reserves a unique session token before restoring the first guest record. Losing that token invalidates previous writers even if the browser clears all site data. Export checks the open session before and after reading records and includes the open draft while saving or when the last storage write failed.

## 20 December 2026 — Bind sandbox commands to the reviewed approval

Codex addressed the separate review of ee0fb2e. Track the reviewed active revision as well as the saved version. Stop, resume and pause now roll back if a concurrent approval replaced that revision. Preview and worker share branch evaluation for missing delivery facts. Invoice previews flag ambiguity, keep one comparison date and clear invoice details after loss of access. The command schema and the bounded preview size changed together. Show precise group thresholds and recipient checks, keep scenario choices keyboard reachable and restore the upload focus ring. Existing SQL bytes are unchanged.

## 20 December 2026 — Revoked access, recipient review and legacy names

Codex addressed the independent review of a345e68 on PR #41. Workflow requests expire invoice matches and map traces on denied access. The approval sheet separates named clients from groups and explains changing membership. Blank historical names use fallback labels without modifying signed-off rules. Only new revisions require nonblank names. The group API guide covers required expected_active_revision, null draft state and coordinated server and client rollout.

## 20 December 2026 — Integrate collection history into Settings

Codex integrated main 61352ff (PR #41) into PR #40 following independent source reviews of c009697 and f502c73. Preserve the compact Connected Accounts props, manager-only lazy collection history, the draft history fallback and both change records. Regenerated the API and TypeScript without drift. The hosted release preflight and synthetic checks cover both new collection migration proposals.

## 21 December 2026 — Mobile draft access, privacy and release checks

Codex owns the Apple, Android, web and shared Help changes. Apple has a temporary guest estimate, native policy reader, consolidated Settings, plan comparison and account-independent access to the verified deletion flow. The Apple manifest is a review candidate. Android uses the installed vault and guarded document destinations, with packaged public pages. Web and Android require a current session for private backups. Help and deletion support stay public. No change to policy approval, SQL or issuance. See [native acceptance](native-acceptance.md) for evidence and remaining reviews.

## 21 December 2026 — Verify the approved schedule on the restored database

Codex reviewed PR #42 at 100be97. Invoice foundation run 50671191143 failed in the 009 restore when the real service requested a function added after the legacy CX13 fixtures. The failure reproduced locally. The workflow now tests the existing fixtures first, applies the remaining verified migrations once in order and checks the sandbox subscription, missed discovery, original approved revision, permission boundaries and settlement. No change to the 39 older migrations, hosted data, grants or sending state.

## 21 December 2026 — Confirm the full effect of Resume

Codex resolved the independent review of ee23ab8. The approved schedule applies to new collections. Resume can also restart eligible earlier assignments under their original recipients and rules. The review explicitly explains both outcomes. A changed approval now offers a fresh read without a command and protects pending edits. Matching client names receive short account-specific identifiers, with the full client ID when suffixes collide. Only the current authorized lookup supplies names. The client map wraps long text. No extra contact fields are fetched.

## 21 December 2026 — Historical and paused schedules

Review42 confirmed the original merge issues were resolved at 3ede990 and identified one more distinction. A stopped schedule is displayed for reference, a paused schedule is conditional on resuming and only an active schedule applies to new collections. The missing-recipient hint now mentions resuming only in a Resume confirmation.

## 21 December 2026 — Require a verified account for every invoice editor

Owner decision. Creating or changing a draft requires sign-in everywhere. This supersedes the temporary Apple estimate and the earlier guest editor. Codex preserved the newer launcher, SDK and access changes through abbbd24 and integrated the reviewed automation changes at e333bc4. Public templates are read-only. No old draft is restored. The web and Android deletion page links to an isolated, confirmed clear action for local records. Help and the three draft notices now use revision 2026-12-21-review.8. Apply App Lock privacy covers to Apple readers and preview sheets, improve legal-link contrast and run the public document, app-return and locked-launch UI tests on disposable Apple simulators. Limit Gradle worker concurrency after a Maven HTTP 429. No new provider or credential.

## 21 December 2026 — Account recovery and native Apple authorization

Codex · #43 · implementation and local checks complete, platform verification pending. A rejected access token previously left a valid-looking editor open. The web and Android account gate now covers authenticated totals, PDFs, private JSON and Supabase REST. A rejected replacement cancels its pending verification. A newly verified replacement can recover when the old grant fails. Only safe reads can retry after rotation. The lock screen explains which records signing out removes. The Apple app binds a single authorization to its state and nonce, handles cancellation, expiry, credential revocation and account-specific 401s, and shares these decisions across windows. No markers, tokens or identities are added to public logs.

Reproduced the original totals error, then all four follow-up browser cases. Chromium passed 96 focused tests covering access, MFA, storage, plans and PDFs. TypeScript, 40 repository checks, Swift parsing and 10 portable Foundation account tests passed. The separate session_source_audit review identified REST coverage, recovery copy, token races and a lost revocation notification under App Lock. Codex addressed those findings here. That source review was partial. It is neither a PR approval nor a provider test.

## 22 December 2026 — Draft precision, input safety and recovery

Codex · #43 · implementation and local checks complete, independent acceptance pending. Reconciled the 17 pending files with 4ae85e7. Preserved the newer setup confirmation tests and Android lockfile. Web and Apple verify the API line components, totals, currency and precision before review. Web also validates restored revisions. Apple setup, editor and Settings use the same 165-currency draft catalog. Shared text explains discounts, tax and line totals. Canonical prices stay intact and nonzero excess precision stays invalid. Keep the seven-digit saved unit-price bound. Only the full invoice totals POST allows up to 128 KiB to cover 100 Unicode descriptions. No financial authority, issuance, subscription or provider capability changes.

The accounting_review session independently compared 825 Swift results and 660 TypeScript responses with Python, plus 330 snapshot round trips. It found the web truncation, unselectable native currencies, rounded tax label, ambiguous share text and the body limit. Reproduced and corrected those problems. Tested 85 Chromium cases, 482 API tests, 40 repository checks, the production web build, strict types, Ruff and all 40 migration file hashes. Rehearsed against #44 at 6710c1a without a merge. Swift 6.2.3 parsing, 18 money and reminder tests, 10 portable account tests and 2,307 scheduler comparisons passed. This is source and isolated test evidence. CI for the pushed head and formal review are separate.

The independent handoff_readiness_review session found two additional financial display failures. Reproduced a paste of 31 spaces and 123.45 becoming 1, and a follow-up proposal displaying an inconsistent subtotal. Codex removed numeric prefix clipping, bounded overlong values with an invalid marker and applied the shared totals guard to the current assistant proposal. Both new tests failed before the fixes. All eight targeted Chromium checks, the production web build and 40 repository tests passed afterward. That reviewer also flagged sharing after a plan or owner change and localized Apple line entry. These remain open in the [next agent record](next-agent.md). No release approval was given.

## 22 December 2026 — Resume from the draft PRs

Codex · documentation checkpoint after #43 implementation 2ac201120c8c0e648ae3fce22ac731017cc61a49 and #44 6710c1a6597f9d770f162840dbbbd8a5e452a601. The combined source produced d3be9df40a2af473bc51e8befe9c672d6ee688d7 without a merge. Verified one external reminder view and preserved the Settings currency picker. The web build, generated contracts, 482 API tests, 40 repository checks, 40 migration checksums, Ruff, mypy, 28 portable Swift tests, 2,307 scheduler comparisons and 99 Chromium cases passed. The browser count includes three temporary screenshot scenarios. No device approval is implied. Checked 109 relative links. Recheck workflows on the published SHA. Documented distinct source reviews, pending Share and reconciliation regressions, hosted gates and required sign-offs. No hosted changes, provider activity, merge or distribution.

## 27 December 2026 — Codex, account switching and free store capture on PR #60

Codex kept the concurrent `f3381a83` work on PR #60 and extended the shared-computer test through setup. The Firefox failure at `f2f4aa01` reproduced once in 12 runs locally. The new test passed 12 Firefox, 5 Chromium and 5 WebKit runs, with the prior account’s records absent before and after setup. No change to admission, identity or the free device limit.

Store captures use one free account and the same INV-0104 and PHP 10,000.00 as the service. Separate Premium journeys still run. The Apple workflow draws the Standard PDF locally with locked dependencies and exposes only the eight listing pictures. The checker refuses Premium or Aries claims and invalidates the review when any picture changes. Both new guard tests failed before the fix. Local checks passed for 10 Android web capture tests, 9 example business tests, 158 repository tests (one Java fixture skipped), TypeScript, mypy, Ruff, the PDF renderer, Swift parsing and shell syntax. Next, inspect both Apple artifacts on this head, render all sizes and check the store gate again. The old pictures remain blocked.

Read-only comparison with Supabase ended at `20261226010000_real_invoices`. Restoring a disposable PostgreSQL 17.12 database built through that file, then applying all eight newer migrations, passed 22 SQL checks and the concurrent message test. This was synthetic data. No live migration, signing, publication or release.

## 27 December 2026 — PR #60 release checks

Codex owns this pass. Initial failure at `846cf420` was `python3 tools/store_check.py`. The store examples also grant Premium despite the free listing. Test with free browser and native captures, missing and modified art, current unit and browser tests, an isolated migration rehearsal and exact-commit hosted checks. Verify historical failures against current results before making additional changes. No production actions.

Codex · [Firefox failure on the new head](https://github.com/nasrinaiv0/vayad/actions/runs/52047453091/job/160930333522) at `f2f4aa01`. The captured page is the second account’s first-run setup. Check isolation at the moment that account gets in, then finish setup and check its workspace too. Exercise the same journey in Firefox, Chromium and WebKit.

## 27 December 2026 — Codex, reconcile the PR #60 verification record

In the rehearsal of `689be920` with `e787bf06`, both branches had added records in the first paragraph of the verification log. Move the PR’s notes to the end to allow Git to keep the main branch’s invoice models and TestFlight checks. No history rewrite. Review the combined source in isolation and rerun hosted checks before considering a release.

## Codex · PR #66 · Signed-in mobile release candidate

Supersedes earlier password, guest and public template instructions. The welcome and deep links now require sign-in for templates and work. Web and Android use email codes, Google and Apple. Android uses the system browser with single-use PKCE and protected storage. Added fold handling, app zoom lock, flat navigation, equal AI consent controls and fitting automation buttons. A 720 × 360 posture change originally put Send off screen. The focused composer now stays above the tabs. Signed-out legal, support, deletion and clear-local-data routes stay available.

See [Android provider and device checks](android-provider-sign-in.md). The offline synthetic bundle built with 137 Gradle tasks and 14 native tests. Type checking passed. The repository run had one obsolete terms check, corrected with 15 settings and eight mobile checks passing. The 54-case browser run had a timeout restoring the invoice while under load. The focused rerun passed the two-tab logout, fold continuity, consent and automation checks. Repeat the signed device, real service and end-to-end checks after integration with #68 and #69. No production rollout or store upload.

Codex reconciled this record with main at 7faf1e19. The following Apple password notes are historical. PR #69 removes that method from native clients.

## 27 December 2026 — Codex · App Review access on Apple

Base `3460d6e279b0a3d063a01f44480c334902533172` includes #60. Google sign-in and updated store art are on #63 at `384bc63a`. Codex owns implementation, verification and review. Keep this branch separate, rehearse it with #63 and preserve Apple, OTP, deletion-only verification, MFA, device limits and server plan checks. No credentials, privileged app keys, reviewer flags, entitlement exceptions or alternate data path.

First test a visible password choice in the existing Apple sign-in screen. Reuse the fixed Supabase token, user and authenticated capabilities calls, the current session vault and RLS. Rehearse a dedicated confirmed user with fictional personal business data, clients and invoices, using the normal owner grant and customer writes. Cover wrong credentials, throttling, expiry, logout, entitlement loss, tenant isolation, invoice editing and PDF output. Use temporary local Auth, PostgREST and PostgreSQL, plus public unsigned simulator checks with synthetic screenshots. Review Apple 2.1 and 2.3.1 and supply App Store Connect instructions. Production provisioning, settings, credentials, real-device acceptance, any launch, signing and store submission remain separate owner decisions. No production writes, paid jobs, migration or deployment planned.

## 27 December 2026 — Password sign-in verification

Codex added the existing-account choice to the Apple sign-in page and a password grant to `NativeAccount`. The ordinary identity, factor, plan, device and vault rules apply. No user flag or entitlement is taken from the client. The password field clears on submit, method change, background and leaving the form. Tests cover failure, 429, identity swaps, plan refusal, MFA, OTP and deletion states, renewal, logout, two invoice revisions, and a PDF request. Only blank password screens can be exported by the new screenshot entries.

The four session tests first failed to compile without the method and then passed with Swift 6.2.3 on Linux, using temporary adapters for unavailable Apple frameworks and test-only service responses. Swift parsing passed for the simulator target. The repository test run found 178 tests, with one local skip and no failures. The isolated Supabase Auth 2.200.0, PostgreSQL 17 and PostgREST 14.18 rehearsal issued a real ES256 password session after 65 migrations. Review provisioning, actual RLS and invoice checks and the Xcode simulator jobs are still pending. No production account or live grant was created.

## Codex · PR #68 · Cross-platform owner controls

After 7601dfe2, added subscription details, explicit external billing protection, active and expiring counts, reviewed version notices, authenticated readers and audit entries. Owner MFA and an active session are required to edit. No guest or reviewer provisions. [Operations guide](developer-console.md) covers prerequisites, timing and limits.

The web build and 21 Chromium owner tests passed. The first notice check exposed the separate Free home screen. Both Free and Premium now pass on web and the simulated Android bridge. A clean local PostgreSQL install passed owner-console, owner-releases and subscription-access using disposable users. Run the reviewed migration only after separate authorization. Integrate with #66 and #69, test MFA with authorized devices and confirm store-managed subscriptions remain outside manual grants. No production owner, setting, message or subscription was changed.

### Follow-up safeguards, 28 December 2026

Codex implemented and checked the [runner and provider safeguards](autopilot-progress.md#delivery-and-payment-checks-from-7faf1e19)
in services/api. The 224 synthetic tests passed. Codex still needs to
rehearse transaction races and actual provider callbacks in an approved
sandbox. Delivery evidence and production activation remain open.

### Read-only balance page, 28 December 2026

Codex added the sandbox web client page and checked it with synthetic
records in Chromium. See [scope and remaining checks](autopilot-progress.md#sandbox-balance-page-28-december-2026).
The API remains disabled in production. Live checkout is still open.

### Codex · PR #72 · Scheduled delivery rehearsal

GitHub job 161999602316 failed on a synthetic invoice that had never been saved and listed a different customer email. Reproduced the failure on a disposable PostgreSQL instance. The mailbox fixture now persists its validated invoice with the recipient used for the simulated delivery. No change to the payment check or missing-invoice behavior. The integration rehearsal passed with isolated database roles and simulated providers. All 130 focused mailbox, client mail and runner cases passed. Verify the new head in hosted CI, including the iPad check cancelled on the previous head. External delivery and payment acceptance remain off.

### PR #70 · suspended personal API access

Codex extended the verified identity middleware from 141d7641. Only a validated personal session with the exact suspended response receives 423, with GET and POST on the Apple disconnect path still subject to owner checks. The new test reproduced 503 before the fix. All 139 focused API tests, Ruff and strict mypy passed after it. Continue the [recovery handoff](account-recovery-handoff.md) with web and Android gating and the isolated worker. No live operation or release approval.

### PR #70 · recovery and worker verification

Codex continued from 4746a7dc. The shared client gates account access and JSON exports, and handles scheduling, reactivation and the deadline. The scheduler handler is disabled and has no cron entry. The policy catalog and version hashes distinguish scheduled and manual cases. Nineteen synthetic Chromium recovery and privacy checks passed including a 320 × 640 light recovery capture inspected locally. The export guard and policy updates followed this browser run. The 145 targeted API checks passed with one deprecation warning, including synthetic provider, retry and duplicate poll cases. Ruff and strict mypy passed. Full regression, linked PostgreSQL worker rehearsal, native testing, policy acceptance and owner approvals remain open in the [recovery handoff](account-recovery-handoff.md). No live action.

## Codex · Combined release verification · 29 December 2026

The publishing candidate integrates PRs #65–72 in a separate branch. Sign-in checks the MFA grant and then the deletion state before permitting access. Pending deletion closes the owner console too. Resolved Apple access without restoring account passwords, and kept the Android PKCE return path. Recovery precedes owner controls in the migration inventory and upgrade rehearsal. The local web build, 15 combined browser checks, unsigned Android build and local database checks passed. See the publishing checklist for outstanding release gates. No production changes.
Codex · #68 migration verification. The inventory check caught a missing entry after the first push. Appended the owner release migration checksum and included the same forward step in the restored-database rehearsal. Inventory checks pass with both the standalone and combined chains. No existing SQL was rewritten.

Codex · [Publishing checklist](publishing-checklist.md) records the integrated heads, local evidence and remaining approvals. Start here for this candidate.
