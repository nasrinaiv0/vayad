# Vayad implementation queue

> **Current handoff · 1 January 2027.** Read and update [HANDOFF.md](../../HANDOFF.md) for each checkpoint. It records the active PR, four pending migrations, verification and the next owner decision. The material below preserves earlier requirements and decisions. Check the [publishing checklist](publishing-checklist.md) before acting.

## 1 January 2027 · Capture the Premium gallery separately

Continue the [Premium store preparation](../../store/paid-review/README.md) on PR #73. Retain the Free assets and compare the paid panels to signed products before upload. Review the owner gates in the [checklist](publishing-checklist.md).

## 1 January 2027 · Finish the Premium listing artwork

The Apple exports at `53b0dadb` show the Standard carousel. Do not use them for the Premium panel. Wait for the updated native grid captures and compare both with **See all**.

Verify the [separate paid candidate](../../store/paid-review/README.md) with signed builds. It requires review of actual store products, private review screenshots, legal details and access.

## 1 January 2027 · Prepare foldable store captures

Inspect all three Apple jobs on the new head. A run without the new display check can show Standard or an inactive Duo panel.

Run the unsigned Apple camera on iPhone, iPad and iPhone Duo. Check the active display before using a Duo export. Use the exact Android viewport ratios. Keep signed builds, physical testing and upload approvals separate.

## 1 January 2027 · Check paid descriptions and prepare an offline review packet

Check both description sets. Use the paid English comparison when the owner has saved a specific version and localized the remaining store fields. Keep the delivery archive free of sign-in details and private billing evidence.

## 1 January 2027 · Keep invoice totals clear of review controls

Codex fixed a reproduced invoice total overlap on wide and square displays. [ReviewPage](../../apps/web/src/features/invoices/ReviewPage.tsx) places actions beside the invoice when the available pane is at least 700 CSS pixels wide. Short phones get a compact total. Printing hides the action area. The missing PDF bridge now gives an accurate message. Changes affect layout and guidance only. Calculation, permissions, dock and native Apple code are unchanged. Reverting the review styles alone could bring back the overlap.

Use the packaged phone and tablet checks and verify both account types. Printing must still omit the review UI. Any updated app code requires new Android artifacts and device verification.

## 2 January 2027 · Stabilize simulator capture and reconcile the nine PRs

Codex gave the simulator photographer two attempts of up to 120 seconds inside the existing 300-second window. It publishes a file only after checking its PNG header and expected screen dimensions. The tests reproduce a partial write, recovery and a second timeout. The staged tree passed 38 store and Apple review tests, workflow validation, mypy and Ruff. A new [Store pictures run](https://github.com/nasrinaiv0/vayad/pull/73/checks) must produce six artifacts before preparing the Apple gallery. All eight original draft heads are ancestors of `07a41ba5`. Keep their histories intact.

All eight draft workstream tips were verified in the history of #73. Use the integration branch for the next code change. Verify all three simulator families before using the new screenshots.

## 2 January 2027 · Verify the combined TestFlight upload after merge

At `d17d0457` Codex updated and read back the nine open PRs. All eight source heads are included. No review threads were unresolved. The new read-only Mobile verification step checks the heads again on #73. After an approved merge, missing Apple keys now fail the TestFlight workflow. The summary ties the signed IPA digest to the commit, version and build number. A separate job waits for Apple to report that exact iOS build as valid and unexpired. Rechecking processing never submits an IPA. See [the merge and retry procedure](app-builds.md#combined-release-after-pr-73).

All 93 local release and mobile tests passed with disposable keys, fake responses and the JDK, including a lost upload response, rate limits, pending or invalid builds, prefix mismatches and a missing source revision. The new ancestry check passed on the real local commit graph with the eight retrieved SHA values. Both YAML files parsed, shell syntax passed, Ruff passed and three tools passed strict typing. This is Codex’s implementation check. No signing or upload used an Apple account. Reverting this change restores the silent skip for missing Apple keys and removes the processing check.

The owner wants the integrated build sent to TestFlight once all nine PRs land. This is conditional on a separately approved merge. Use a single merge commit on #73 with all eight source revisions included. Merging the source branches separately can trigger existing delivery jobs before integration. Do not sign or upload from a draft branch. Keep public distribution, commercial checkout and live migrations on hold.

## 1 January 2027 · Playback across scene changes

Keep the [audio correction](https://github.com/nasrinaiv0/vayad/commit/392780f9781932293d2197757659a732d8b481cc) and the follow-up in [timeline.ts](../../apps/web/src/features/film/timeline.ts) together. A browser can advance an old caption again when its playback rate changes, even when it has already ended. Use the effect end times, including any delay. Test three rapid scene changes with a slow speaker, then watch all five scenes without input. Confirm that a delayed first animation frame still shows a smooth move. Run the complete playback suite after changing the clock. The initial audio-only checks missed these issues.

## 31 December 2026 · Introduction

Automatic playback with narration and music replaces the older play, silent and skip buttons described below. The first visit and replay share the same player. Tap to pause or resume, swipe up to skip and swipe sideways for scenes. Android Back, Escape, arrow keys and Space work. On browsers that block sound, the first tap enables it without restarting. Apple respects Silent Mode. Reduce Motion uses narrated stills. Apple assistive controls let the viewer step through at their own pace. Check the [current handoff](../../HANDOFF.md) and [matching CI results](https://github.com/nasrinaiv0/vayad/pull/73/checks) for device evidence. Do not restore the old start screen.

Check reduced motion in a foreground Firefox window with no input. Leave the window alone for the whole film, then repeat while rotating or resizing. The five stills must advance with narration even when a browser blocks sound or stops repainting. Do not use a continuous animation-frame probe for this check. Forcing repaints can hide timing failures. The last still should stay visible for about 7.2 seconds before welcome. The previous [Android verification at a9e0dbb8](https://github.com/nasrinaiv0/vayad/actions/runs/53014147981/job/164151022964) passed without the first-use confirmation.

For playback regressions, run the whole film without freezing the clock. Compare the picture with the device audio position through the last spoken line under load. For web playback, sample the camera time, AudioContext.currentTime and getOutputTimestamp() when available. Compare the sound that actually reached a speaker with the original voice track. Confirm late tracks join each other without restarting and that sound stalls never block progression. Keep device recordings separate from any preview using the original soundtrack. The 1 January timing fix affects web and Android, including Reduce Motion. Check that a new caption clears the last one and that the first sentence plays in full on a cold start. Test each audio file arriving late on its own. On Android confirm the progress indicator announces the scene, the clock and navigation remain readable and Back restores the page theme. A fresh install must never show the system’s immersive mode confirmation. The [failed Android job at f066f013](https://github.com/nasrinaiv0/vayad/actions/runs/53012011439/job/164143909994) caught that overlay. Keep the previous emulator failure at `b4ad35f3` distinct from the matching Apple simulator passes.

## 29 December 2026 · Publishing candidate

Codex owns [draft PR #73](https://github.com/nasrinaiv0/vayad/pull/73) on `codex/publishing-candidate`. Work from that branch. The older individual branches below do not include all the fixes. The [publishing checklist](publishing-checklist.md) distinguishes implemented work from deployment, device and store evidence.

1. Check the current commit and [GitHub results](https://github.com/nasrinaiv0/vayad/pull/73/checks). The Apple jobs export only named synthetic screenshots. Inspect the Free account sheet (`settings-account-free`) and `settings-add-account` on both iPhone and iPad, including dark and narrow large-text views. The tests share app storage. Close each WorkWorld and finish each invoice screenshot with its scoped `withAccount` helper before signing in to another fixture. Retain the production check for locked files. For web and Android, keep the returning sign-in and three-account tests together. If the account button cannot be tapped after a switch, inspect focus and the hit target. Keyboard users must still be able to reach Skip to content.
2. Exercise **Your account → Add another account**. Code starts in Apple AccountViews.swift and NativeAccount.swift and web AccountPanel.tsx and accountAddition.ts. Keep the original login until explicit confirmation. Keep the one and three device limits. Verify Back before and after OTP, provider cancellation, an in-flight return, MFA, logout, restart, switch and downgrade. See [device verification](android-provider-sign-in.md).
3. The owner must approve a backup and both hosted migrations in order before approving a merge. Verify the worker, owner provisioning, /owner and /owner/ with MFA, and recovery with [the deletion checklist](account-recovery-handoff.md). A merge deploys Vercel and may trigger signed TestFlight and Android builds. Keep public release on hold until paid features pass. Do not send messages, initiate live payments or submit to either store without separate approval.
4. Configure [test checkout](store-test-builds.md) privately. Test with a sandbox or Google license testing identity and a normal Vayad account without a complimentary grant. Test purchases never issue live access. Complete the [lifecycle matrix](play-billing-sandbox.md#release-acceptance-record--29-december-2026) and live entitlement implementation before public sales. Apple and Google handle cancellations and refunds.
5. The owner will make the [ordinary review account](store-review-access.md) and configure access via the console. No guest, password or tester bypass. Verify independent repeat access. Check [every Apple localization](apple-review.md) for the standard license, policy and support links. Validate the exact signed build, reviewer paths, physical devices and store declarations. Record results without secrets.

The [progress log](master-remediation-progress.md) and [completion register](claude-completion-record.md) document the implementation and test limits. Earlier records are retained for history.

**28 December 2026 — Codex, owner console and Apple unlock**

[PR #68](https://github.com/nasrinaiv0/vayad/pull/68) keeps [Apple device unlock](../superpowers/plans/2026-12-28-device-unlock-and-console.md) and the [web console](developer-console.md). The owner withdrew guest and tester entry. No special reviewer login, invitation or guest schema belongs in the release. The standalone console requires an existing account, a fresh authenticator challenge and current owner authorization. Verify both URL forms, sign-out and revocation on an approved deployment. Coordinate regular account entry and template access with the other sign-in changes before release.

The responsive test now checks the Overview grid and the account label separately. Review the phone and desktop captures and [current checks](https://github.com/nasrinaiv0/vayad/pull/68/checks) before release.

Test the device lock both when first launching and when returning over a form, a sheet or an alert. Choose **Use device passcode** with Face ID also enrolled. Cancel and retry each method. The app must never display or store entered digits. Verify a saved session opens after one check and no account content appears on failure. Check the [record](claude-completion-record.md) and the PR before proceeding to release.

## 28 December 2026 — BILL1 sandbox restore

Codex implemented [Apple and Play test restores](play-billing-sandbox.md#restore-a-test-purchase) in [#71](https://github.com/nasrinaiv0/vayad/pull/71). Server reads check the signed-in owner's opaque binding on every attempt. Apple verifies signed transaction and renewal data. All 88 synthetic billing tests, strict mypy, Ruff and the OpenAPI comparison passed. The [progress record](master-remediation-progress.md#28-december--bill1-sandbox-reconciliation) tracks the checks and handoff. Codex still needs approved store configuration and sandbox evidence, native checkout, Play acknowledgement, certificate revocation checks and durable provider reconciliation. No customer access or production permissions changed.

**27 December 2026 — the iPad check of PR #63, and two owner decisions**

Mobile verification run 52167651932 on `384bc63`: the iPhone job got no Mac in two attempts. The iPad job built the app with the Google button and passed all 498 tests, then `ReaderTests.testAppLockHidesWelcomeAndEditorOnColdLaunch` failed with "Timed out while launching application via Xcode" after 196 seconds. The next two tests started the same build in ten seconds and passed. `ReaderTests` already starts the app once more when the simulator reports "does not have a process ID"; it now does the same for this message. An app that can't start still fails at the second start.

The owner decided on 27 December: "Compare plans" and the "With Premium" sections stay in the iPhone app. The owner also states that all legal documents are approved, by the owner's own approval; no lawyer's review is recorded and the texts are unchanged.

**27 December 2026 — "Continue with Google" on iPhone and iPad.** Executor: Claude Fable 5.2, who also checked it. Not on `main`, not pushed.

- *Owner:* "fix vayad in ios why the google sign in is not showing".
- *Cause.* The iPhone and iPad app never had the button. `Features/SignInView.swift` offered Sign in with Apple and a code by email only, while the web app offers Apple, Google and email. Nothing was broken or hidden.
- *What was built.* `Features/GoogleSignIn.swift`: the button under Apple's, same width and height, the page's own surface with a hairline, Google's mark drawn from the paths of the web's `GoogleMark`. No Google SDK, no new dependency, no image. It opens the system's sign-in page (`WebAuthenticationSession`, private to this one sign-in) at `/auth/v1/authorize?provider=google` of the account service with a PKCE challenge. `Core/GoogleSignInAttempt.swift` keeps one attempt, checks what comes back and gives the one-time code with its verifier to `NativeAccount.authenticate` (`/auth/v1/token?grant_type=pkce`). From there it is the same sign-in as Apple and email: plan check, one Free account per device, the second step, the terms record, the saved sign-in behind Face ID. Not shown while an account is being deleted, like Apple's button.
- *Return address.* `com.nasrinai.vayad://signed-in`. It needs no entry in `Info.plist` or `project.yml`: the system's page hands it back to the request that opened it. The project is generated by XcodeGen from folders, so the new files need no listing.
- *Before the button can work: one live setting, with the owner's yes.* The account service (Supabase Auth, URL Configuration, Redirect URLs) must allow `com.nasrinai.vayad://signed-in` next to `https://vayad.nasrinai.com/`. Until then the service sends the person to the website inside the sign-in page and nobody gets in; closing the page shows no error. Do this before a build with the button reaches TestFlight. Nothing changes in Google's console: Google returns to the account service (`…supabase.co/auth/v1/callback`), which is already allowed for the web app, and never to the app.
- *Checked.* On Linux: `VayadTests.GoogleSignInTests` (11 tests: the RFC 7636 example, one attempt at a time, the verifier used once, refused returns, a closed page, the address, the mark, and the sign-in against a stand-in service) and the whole Core run, 420 tests, where only `SessionTests.testAnAccountThatFindsNoRoomTakesNothing` fails, as before. The screens type check against stand-ins with the known leftovers only.
- *Not checked.* Nothing was compiled by Xcode or run on a device. `GoogleSignIn.swift` meets Apple's real `WebAuthenticationSession` and CryptoKit for the first time in the Apple workflow, where `AccountTests.testGoogleChallengeIsTheHashOfItsVerifier` and the pictures of `SettingsScreensTests.testSigningIn` also run. No sign-in with a real Google Account has been made: that needs the setting above and a TestFlight build.
- *Checked again, 27 December.* A second Claude Fable 5.2 session read the whole change and tried to break it. It found two faults in the screen and fixed them. One: the button's task held the whole sign-in, and the button leaving the page at the plan check stopped it, so a Google sign-in would have ended on "Try again" (`GoogleSignIn.sign`, the trip now ends when the system's page closes). Two: with large text or a narrow screen Google's button grew and Apple's stayed 50 points high; Apple's now takes its size from `GoogleSignInFace`. Both fixes are type checked only. It found nothing wrong in the attempt, the address, the code exchange or what is kept. Linux run after the fixes: 420 tests, the same one known failure.
- *Look at before a merge.* The pictures `signin`, `signin-dark` and `signin-large` from the Apple workflow: Apple's button is drawn by the system and nobody has seen it at the new height with large text.
- *A merge.* It changes the iPhone app, so it signs a build and uploads it to TestFlight. The web and Android apps don't change.
- *Store.* `store/README.md` now says that Google stands under Sign in with Apple (guideline 4.8) and what Google gives the account service. The reviewer's notes and the privacy answers in App Store Connect should say the same before a build goes to App Review.

**28 December 2026 — Codex, native code entry**

Codex · [PR #69](https://github.com/nasrinaiv0/vayad/pull/69), starting at `e24691930da1c753aef42ceff1bd8ad75fae4306` on `7faf1e19f7245a97e7151cc32aea807b4fe1bcfa`. The owner's decision to remove account passwords supersedes the #64 sign-in instructions. First guard Apple, Google and email code access. Remove the password controls and grant from SignInView and NativeAccount, retire their captures and exercise session renewal, MFA, deletion, invoice editing and export with synthetic code sign-in. Keep device unlock and server authorization intact. Run isolated Swift and repository checks, then inspect unsigned simulator checks. Reviewer access must work independently before submission. No hosting, credential or distribution changes.

Owner follow-up · Require sign-in for the app, including templates. Keep only introduction, help, legal documents and sign-in or deletion entry public. No guest or tester accounts. Update the store checklist for the unresolved Apple review requirement. Codex will also audit iPhone Duo using Apple's guidance, test fold geometry and resize continuity in isolation, and keep actual pose and camera checks open.

Codex · The optional notice from #68 uses the authenticated `release_notice(p_platform, p_version)` call once when the signed-in workspace opens. Test iOS, iPadOS and macOS with synthetic replies, including an absent function, null, expired identity and refusal. Plain text and dismissal only. The notice must never affect sign-in, authorization or app availability.

Implementation · Codex removed account password input, the dedicated grant, password screenshots and public template access. Apple, Google, email codes, MFA, app lock and deletion remain. The signed-in Home view can dismiss an optional text notice. No request runs at the sign-in gate. iPhone Duo now uses native account and navigation labels on vertical bars and keeps single-column forms, template selection and the composer clear of active folds. Read the [Duo audit and device checks](../../apps/apple/README.md#iphone-duo-checks).

Evidence · The two sign-in regressions failed before the change. Swift 6.2.3 on Linux ran 13 isolated tests with service stubs and temporary platform adapters five times after a test began waiting for asynchronous logout. The sign-in checkpoint ran 184 repository tests with one skip. The expanded changes passed 61 Apple checks, 19 native release checks, store file validation and Swift parsing for iOS Simulator and macOS. The added window resize, invoice edit and PDF tests require Xcode. Check the published revision and captures on #69. Actual Duo poses, delivery and device acceptance remain open. App Review access under 2.1(a) is blocked. No merge, deployment, real account, signing or submission.

The four code images have distinct export names. Check the new mobile run for iPhone and iPad after the duplicate-name fix.

On `codex/apple-code-autofill`, see the [verification record](claude-completion-record.md). Inspect the Apple `code`, `code-dark`, `code-large` and `code-factor` captures. Verify AutoFill with Mail enabled, native Paste with one copied code, a failed attempt, a resend after leaving Mail and a second factor. Check the system's Reduce Motion switch and the app's motion setting. Use a controlled inbox after approval. Do not attach codes, addresses or credentials. A merge deploys Vercel and triggers a new TestFlight upload. The website and Android UI have no code changes in this branch.

**27 December 2026 — PR #60 is live, and the store pictures were made again for the first release**

The owner approved the eight database updates and the merge. All eight (`20261226011000` to `20261227090000`) are on the live database, its structure matches the rehearsal (1,166 of 1,166 fingerprints) and the data is unchanged. `main` is `3460d6e`, the production deployment is ready, TestFlight run 8 uploaded and `Vayad-android-108.aab` is an artifact of the Android run. Not checked: the build inside App Store Connect, a signed-in invoice on live, real phones.

The store pictures and texts now show only what an account without a subscription can do. One session rebuilt them and a second one reviewed every picture and text. iPhone and iPad screens come from Store pictures run 52050192374 on `56286c6`, whose code equals `3460d6e`. Texts changed: App Store subtitle "Clean invoices, saved as PDF", keywords without "qr" and "template", the Play description names the business name instead of the logo, and the Play release note is written for a first release.

Left open for a decision or a later change:
- The iPhone Review page shows "Compare plans", and the page behind it describes Premium and Aries although nothing can be bought. App Review can object (2.3.1, 3.1.1). Hiding it needs an app change and new captures.
- iPhone "How to pay" and Business details show "With Premium" sections to every account.
- Web and Android Settings, "Sender and logo": an account without a subscription can save a logo that the editor never prints, and the sender block shows twice (`InvoiceDefaults.tsx`).
- Google's own page for picture sizes could not be read; the sizes come from published guides.

**27 December 2026 — Codex, reconcile the PR #60 verification record**

In the rehearsal of `689be920` with `e787bf06`, both branches had added records in the first paragraph of the verification log. Move the PR’s notes to the end to allow Git to keep the main branch’s invoice models and TestFlight checks. No history rewrite. Review the combined source in isolation and rerun hosted checks before considering a release.

**27 December 2026 — Codex, public release check and review access.** Main `3460d6e2` includes #60, #61 and #62. The production validator on this branch requires both copies of `message_apps` to be empty. The updated check passed on current public replies. See [the record](claude-completion-record.md#27-december-2026--publication-checks) and the PR for test evidence. For store review, verify the chosen binary contains [#64](https://github.com/nasrinaiv0/vayad/pull/64). Build 108.1 uses Apple or an emailed code. The iPhone and iPad simulator pictures on #64 show the password option independently of [#63](https://github.com/nasrinaiv0/vayad/pull/63). Test the signed build on a clean device. Keep sign-in details in the private App Review fields. Never add a fixed email code, a privileged account or a paid-plan exception. No new migration or native build for this release-check patch.

**27 December 2026 — Codex, account switching and free store capture on PR #60**

Codex kept the concurrent `f3381a83` work on PR #60 and extended the shared-computer test through setup. The Firefox failure at `f2f4aa01` reproduced once in 12 runs locally. The new test passed 12 Firefox, 5 Chromium and 5 WebKit runs, with the prior account’s records absent before and after setup. No change to admission, identity or the free device limit.

Store captures use one free account and the same INV-0104 and PHP 10,000.00 as the service. Separate Premium journeys still run. The Apple workflow draws the Standard PDF locally with locked dependencies and exposes only the eight listing pictures. The checker refuses Premium or Aries claims and invalidates the review when any picture changes. Both new guard tests failed before the fix. Local checks passed for 10 Android web capture tests, 9 example business tests, 158 repository tests (one Java fixture skipped), TypeScript, mypy, Ruff, the PDF renderer, Swift parsing and shell syntax. Next, inspect both Apple artifacts on this head, render all sizes and check the store gate again. The old pictures remain blocked.

Read-only comparison with Supabase ended at `20261226010000_real_invoices`. Restoring a disposable PostgreSQL 17.12 database built through that file, then applying all eight newer migrations, passed 22 SQL checks and the concurrent message test. This was synthetic data. No live migration, signing, publication or release.

**27 December 2026 — Codex, existing password accounts on web and Android**

In the 28 December follow-up, `apps/web/tests/signin-focus.spec.ts` reproduces both inset lines while typing an email or password. `components.css` now gives focus to the whole sign-in surface. Verify the real Android keyboard and system high contrast on device. No changes to the bottom navigation.

Branch `codex/existing-account-password` starts from `3460d6e2`. See [sign-in](sign-in-and-designs.md) and the [verification record](claude-completion-record.md). The shared form calls the standard password grant. It does not create or recover passwords. Test it with `apps/web/tests/account-password.spec.ts` on the isolated fixture. The emulator checks for both controls offline. Never type credentials in CI. The iOS and iPadOS work is separate on [#64](https://github.com/nasrinaiv0/vayad/pull/64).

Run the password and arrival tests together. The latter includes the short-screen legal link regression at 390 × 664 with larger text and the heading alignment when switching methods. When skipping setup before another route, wait for Home via `skipSetupToHome`. Verify CI and inspect the Android emulator capture on the proposed commit, then confirm the approved signed build on a clean device. An approved merge deploys the website and builds a signed Android bundle. It starts no TestFlight upload. Store release remains a separate decision.

**27 December 2026 — Codex, PR #60 follow-up.**

The owner asked to fix the blockers and failed tests against the advanced branch. Starting from `846cf420` and checking against main `e787bf06`. Reproduce the stale store pictures and free-account mismatch, check recent Apple and browser failures, compare the database ledger, rehearse the unapplied changes privately, and check the remaining financial and release risks. Keep this PR unmerged. No live writes, signing, deployment or publication.

Codex · [Firefox failure on the new head](https://github.com/nasrinaiv0/vayad/actions/runs/52047453091/job/160930333522) at `f2f4aa01`. The captured page is the second account’s first-run setup. Check isolation at the moment that account gets in, then finish setup and check its workspace too. Exercise the same journey in Firefox, Chromium and WebKit.

**28 December 2026 — Codex, sign-in email recovery**

Branch `codex/sign-in-email-repair` starts at `7faf1e19`. See the [operator guide](email-templates/README.md) and [verification record](claude-completion-record.md). Keep the static paper plane and the text brand together when updating the body. Run `go run tools/signin-email/main.go` from the repository root for an offline render. CI never reads the hosted project. Only an authorized operator can compare both Auth templates, back them up privately and correct a broken body. A merge deploys the repository through Vercel without installing Auth templates or triggering a new app build. Check each affected flow with a controlled inbox after separate approval.

**27 December 2026 — the 23 journey points checked again by four sessions, and the invoice inside the reminder email.** Executors: Claude Fable 5.2 (checks, joining, review of the email) and Claude Opus 5.6 (design of the email). Checked by the implementer's side, not by a second person.

- *Owner, 27 December:* "now make sure in automation, it will send automated the invoice summary in html form inside the email. it should be premium layouts that shows the items and the total invoice and the mode of payment add button for any link added for payment." Then: "is it premium enough? where are the logos?" and "make it premium now".
- *Database, before the merge and with the owner's yes:* `20261227090000_follow_up_invoice` joins the end of the list after `20261226043000`.
- *Words.* A follow-up paused for a payment reads "Reported as paid. Paused" on the web and the iPhone, because the person may have recorded it themselves.
- *Stores.* The listing texts describe what every account gets; Premium and Aries wait for in-app purchases. Name "Vayad: Invoice Maker". The pictures still have to be made again without Premium pages.
- *TestFlight.* Run 51985727306, attempt 5, uploaded build 106.5 of `main` after the owner saved `APPLE_CERTIFICATE_KEY` and turned on App Groups for both App IDs.

- **Invoice email in the design of the invoice (slice/mail-summary, commit `b77f514` on `01ce36e`, executor Claude Opus 5.6).** Owner: "is it premium enough? where are the logos?", then "make it premium now".
  - `services/api/mail_look.py` (new): `look_of(draft)` gives the colors of the saved invoice's design with the person's changes, by the PDF's rules, and every text color at 4.5:1 or better. `logo_picture()` draws the stored logo anew (PNG, at most 40 KB, no metadata, own ground) and `code_picture()` makes the same QR code as the PDF through `payment_methods.qr_code()`. `head`, `card`, `button` and `message` build the frame. Pictures travel inline by content ID.
  - `invoice_summary.summarize()` returns head, invoice rows, ways to pay, text and pictures. `compose_reminder()` puts "Choose when to pay" under the total and the payment cards after it. `invoice_email.compose()` uses the same head and cards around the PDF pages.
  - Standard uses the blue of its PDF, `#174A8B`. The logo comes from the saved invoice only, not from the profile, as on the invoice.
  - *Database, before the merge and with the owner's yes:* `20261227090000_follow_up_invoice.sql` was changed in place because it is not live. It now returns the logo and leaves out only the page background. New sha256 `566194a92150783488b690496ede6a01d933d04e79a1e095722c97fb9725a88d`.
  - Checks: pytest 1777 passed, mypy, ruff, unittest 155, `tools/words.ts`, database rehearsal with 26 SQL tests. Worst case tried: 50 KB of HTML, 97 KB in total. Pictures at 320 and 640 in `scratchpad/looks/mail-summary`. Not checked in real mail apps, and the codes were not scanned with a phone. Nothing was sent; follow-ups and email stay off.
  - Open: the preview before the first email shows only the invoice pages; no preview of the reminder in the app; a follow-up still finds its invoice by number.
- **Invoice email, review of the whole feature (slice/mail-summary, commits `fae56d6`, `2431903`, `a8eddca`, `1f61085` on `b77f514`; executor Claude Fable 5.2, checked by the implementer's side, not an independent second person).** Owner: "is it premium enough? where are the logos?", then "make it premium now".
  - *No reminder for a paid invoice (`2431903`).* `vayad_private.read_follow_up_invoice` answers `{"settled": "paid"}` when the person recorded the whole total of the one certain invoice as paid. `follow_up_runner._handle` then calls `decide_follow_up` with `paid` before any mailbox is read; nothing is sent. An invoice of zero gives nothing. Hook: `follow_up_runner.Settled`, `_summary`.
  - *Database, before the merge and with the owner's yes:* `20261227090000_follow_up_invoice.sql` was changed in place again because it is not live. New sha256 `3dd8d556457666ff9d654a24ba9e52d940876fb3ce8f8c009aa164b6d73fba12`. Rights unchanged: only `vayad_follow_up_runner`. `supabase/tests/follow-up-invoice.sql` now checks every role that exists.
  - *Contrast (`fae56d6`).* `mail_look._look`: the ground around the card keeps the plain paper when the ink would fall under 4.5:1 on the tinted ground. Found with a person's own colors at 4.5 to 4.9:1.
  - *Empty logo (`a8eddca`).* `mail_look.logo_picture` returns nothing for a logo without a visible pixel; the name is the mark.
  - *Long total (`1f61085`).* `invoice_summary._due` marks a shortened total with class `t`; the style block sets it at 30 px from 600 px width.
  - Tried without finding a fault: injection through every typed field, alt texts, content IDs and mail headers; unsafe links; broken, animated, oversized and bomb logos; amounts against the PDF in currencies with 0, 2 and 3 decimals; part payment; another owner's invoice; rights of every role in a throwaway database; size (worst 49.7 KB HTML, 97 KB in all); stripped styles and blocked pictures; right-to-left; the plain-text part.
  - Checks: pytest 1800 passed, mypy, ruff, unittest 155, `tools/words.ts`, database rehearsal with 26 SQL tests. Pictures at 320 and 640 in `scratchpad/looks/mail-summary`. Not checked in real mail apps; the codes were not scanned. Nothing was sent; follow-ups and email stay off.
  - Open: an archived unpaid invoice still gets the short reminder; the preview before the first email shows only the pages; no preview of the reminder in the app; a follow-up still finds its invoice by number.

- iPhone and iPad follow the corrected journeys (branch slice/check-iphone, 08a50b5 to 6832ad8). Checked on Linux only: Core 403 tests, type check of all screens. Not built or seen on a Mac.
- 08a50b5 A sign-in that ends by itself or is refused keeps invoice, clients and chats locked for the same person (NativeAccount.endSignIn, close, lock). Only logout(), removeFromDevice() and another person erase. A sign-in ended from another device or a deleted account still erases (AccountService.wasEnded). Accept: SessionTests on a Mac, including testAnAccountThatFindsNoRoomTakesNothing, which the Linux stand-in can't run.
- 258f507 PaymentForm.Problem.tooMuch and PaymentForm.refusal: more than the balance is said before sending; a 409 shows the service's words.
- 0b54b5e DraftStore.exceedsSavedPriceLimit is nine digits (needs migration 20261226031500_larger_prices live). Dates.usable (1900 to 2100) limits every date field. DraftStore.missing and canGoOut; ReviewView(fix:) shows "Still missing" and keeps Send, Download, share and print off without any item. Accept: pictures of Review with an untouched invoice on iPhone and iPad.
- 6feb237 MessageDesk.readyStep(of:), write(_:for:), putAway(...) with Undo for 8 seconds; PlanStudio.unsavedWords for a step's sheet. Accept: on a device, Edit the message, Close, open again; Skip this one, Undo.
- c4f0206 DeviceAnswer(to:_:ai:) offers a page only to someone who names one; DeviceAnswer.noDesigns.
- 36905ae A wrong email code says "That code didn’t work. Check the digits, or send a new one."
- 3e28f3a "Start reminders" and "Remove" everywhere except the chat's suggestion; tests/test_apple_work.py compares with the web.
- Open: lx_two.py's stand-in for AccountSlots always says yes; lxm-check lacks stand-ins for SheetFile and LockWindow.
- Journeys check, part "nobody loses what they wrote, nobody sees what someone else wrote" (branch slice/check-work, 28084b9..b229516, executor Claude Fable 5.2). J05, J06, J07, J08, J21 hold. J02, J03, J09, J10 had gaps that are fixed here.
- `features/account/DeviceGate.tsx`, `lib/workspace.tsx`: what an earlier account left goes when the next account gets a place on the device (`forgetAccounts(owner)` after `deviceSlot`), no longer at sign-in. "Use another account" on the device-limit page ends the sign-in with `endSignIn` when that account has no records. Acceptance: `sign-in-ended.spec.ts` "signing in with the wrong address…", `device-records.spec.ts` "the next person to get in…". Owner decision pending: keep this or return to erasing at sign-in.
- `lib/profile.tsx`: a change that didn't reach the account waits under `vayad.profile-waiting.<account>`, is shown on top of the account's copy at the next load and sent then; `clearProfile` removes it. Acceptance: two new tests in `profile-safety.spec.ts`.
- `lib/deviceRecords.ts` `beforeLock` / `storeBeforeLock`, called in `features/account/privateWorkspace.ts` before a refused or expired sign-in locks the records; `lib/draft.tsx` stores the waiting edit there. Acceptance: `sign-in-ended.spec.ts` "the change that was being typed…", `session-validity.spec.ts` "a rejected totals session…" (rewritten on purpose).
- `features/account/LogoutDialog.tsx`, `lib/unsaved.ts` `hasUnsaved`: the log-out question lists "What you wrote and didn’t save yet". `lib/leftRecords.ts` also removes sessionStorage keys that end in an account id. `features/send/ReadyList.tsx`: own words of a reminder go once Skip or Mark as sent reached the service.
- Open: Skip / Mark as sent is lost on reload, leaving or Log out within the eight seconds of Undo; Free setup is offered again in every new tab; unsaved words are silently not kept when storage is full.
- Checks at b229516: tsc clean, tools/words.ts clean, 155 Python tests OK, browser: 26 + 125 passed in the touched specs (95-test run before the two rewritten tests: 93 passed, 2 pinned the old behavior). Not run: whole browser suite, iPhone app.
- check-rest (branch slice/check-rest, on 28084b9): J11, J12, J14, J17, J19, J20, J22 hold on the joined code; J18 and J23 needed more. Commits 453ce96, 6149c3f, acf21f0, f3fbcdd, 5b5a8d6 (b96eda2 from the earlier session kept).
- Recurring invoices: new apps/web/src/features/settings/scheduleSources.ts reads by id the invoices of schedules that are not in the loaded list (changed or older than 50), so every saved schedule has number, client and total. Days of a schedule are written with formatDate, without an hour. Codex: decide whether a schedule should follow the newest version of a changed invoice (recurring_draft_rules.source_draft_id stays the old id).
- Aries on the device: a currency written as a word (dollars, euros, pesos…) adds the question WHICH_CURRENCY in proposal.ts readDraft. iPhone still to do: Core/SentenceNumbers.swift and a case in contracts/messages/requests.json, so both read it the same way.
- iPhone words changed without a build: RecurringView.swift (Remove, Remove this schedule?), Core/RecurringDrafts.swift (Schedule removed.), SendSheet, ReminderPlanForm, ClientReminders, InvoiceSection, StartReminders (Start reminders). Needs the Swift build and tests before it counts.
- New tests: own-clients-plan 'Start reminders with nobody chosen…', save-goes-on 'a late answer about a save that was cut off…', recurring-and-export 'a schedule names the invoice it copies…', before-sending 'on a narrow phone…', aries-reader 'a currency written as a word…'.
- Open: at 320x568 the AI consent card hides Allow / Not now under the message field until scrolled; the checker list looks/check-rest/faults.tsv (Privacy policy index, Appearance links, Help answers) was not gone through.
- Amounts, checked again on slice/check-money (base 28084b9, head 4045ce3). Six commits: 0455880 field reader, b9e369f sentences (web + iPhone), 9b6c128 payment above a billion, 37c9477 import of "15.000", 0909132 exact workbook numbers on iPhone, 4045ce3 stale payment test.
- apps/web/src/lib/amount.ts: letters beside an amount must be a catalog currency code or an Intl currency symbol, otherwise the field asks; the person's own thousands mark counts for every currency, also three decimals; new exports isBetweenThousands(mark, locale), HIGHEST_TOTAL, and moneyRule(digits, zero, most).
- contracts/messages/requests.json gained 6 examples (a price never starts or stops inside a longer number; "7307,2" is 7307.2). Both readers pass them. The shared-sentences Swift test only runs on Linux if "requests" is added to FILES in the scratch tool agent/lx_iphone.py; without it the test is silently skipped there.
- apps/apple: ItemSheet.number(_:locale:) takes the locale, ItemSheet.exact(_:) replaced SheetFile.plain. SheetFile.swift was not compiled on Linux; please build once in Xcode. Acceptance: ItemSheetTests, SheetFileTests and AriesRequestTests pass on the simulator.
- Limits agree and were run in a throwaway database: price 9 digits and up to 4 decimals (domain.py, invoicing.py, assistant_cards.py, valid_items in 20261226031500_larger_prices.sql, Assistant.swift), total up to 999,999,999,999, payment up to the balance.
- Open: 9-digit prices were not walked through list, client page, Home, export, duplicate and real PDF in the browser; recurring copies at that size rest on larger-prices.sql; web sentences read "1.500 hours" as 1.5.
- Test changed on purpose: apps/web/tests/client-profile.spec.ts lines 113, 115, 120 now use the payment sheet's real sentences.

**27 December 2026 — everyday journeys, from the fifth reviewer, and one way to read an amount.** 23 points, all corrected, then joined with the other four groups. The whole browser suite ran on the joined version: 1149 of 1159 passed, and the ten others were tests that still described the old behavior. They are corrected.

- *Amounts.* `lib/amount.ts` is the only reader of a typed amount on the web: payment, item, discount, tax. It reads and shows the marks of the person's own format (`amountToType`), also in other scripts, and asks when 1.500 could be two amounts. `lib/typedAmount.ts` is gone. Sentences to Aries read 1500,50 and 1.500,50 the same way on the web (`features/chat/sentence.ts`) and the iPhone (`Core/SentenceNumbers.swift`); both run the examples in `contracts/messages/requests.json`.
- *Database, before the merge and with the owner's yes:* `20261226031500_larger_prices` joins the list, between `020000` and `041500`. A price can have nine digits before the decimals, as the total already allowed.
- *Nothing typed is lost.* An invoice stays on the device when a sign-in ends by itself (`lib/leftRecords.ts`), a failed read of business details never overwrites them, two tabs show the same invoice and ask when both changed it (`ChangedElsewhere`), a save finishes after the person leaves the review (`useCutOffSave`), and unsaved terms, names and reminder words wait for the same account.
- *Review.* It lists what is missing (`StillMissing`), and Send, Print and the PDF wait for a first item.
- *American English* in every text a person reads, on every platform. `tools/words.ts` and `tests/test_spelling.py` hold it.
- *iPhone and iPad.* Bars with words over a page have a surface in front of their glass (`vayadReadingGlass`), so text that scrolls below no longer mixes with the total.
- *Open:* four sessions are checking the 23 points again on the joined version. Their corrections follow in their own commits.

**27 December 2026 — Codex, release evidence.** The picture test now uses `.openInvoice` for an existing invoice. The replacement prompt obscured three listing screens on both devices in the previous evidence. Check fresh iPhone and iPad captures, rebuild the store artwork, inspect each image and run the separate freshness check in `store/README.md`. The browser greeting test also waits for active handlers after the simulated return to the app. No product behavior changed. See the PR for commit and CI receipts. All seven database migrations on this branch need approval and verification first. Apple still needs working signing access on main.

**26 December 2026 — accessibility and speed of the web app, from the fourth reviewer.** 13 points, 11 corrected. Web and Android share this code. No database, contract or server change. All 1080 browser tests passed in that copy.

- *Keyboard on a phone held sideways.* While the keyboard is open and the window is low, the top and bottom of a sheet scroll with it, so the field in use stays visible.
- *Introduction.* Music and voice download only when somebody turns the sound on: 0.9 MB less on a first visit. The waiting logo no longer jumps, and the focus starts inside the film.
- *Focus.* `lib/keepFocus.ts` gives the focus back when a button is switched off or removed. A form that can be saved again uses `components/ui/SaveButton.tsx`: with nothing to save it is dimmed (`aria-disabled`), not `disabled`.
- *Contrast.* `styles/contrast.css` marks what is chosen, buttons and boxes with a line when the device asks for more contrast or uses its own colors. A new chosen state needs `aria-checked`, `aria-pressed` or `aria-current` on the button.
- *Home.* Its code loads during the account check. Lab figures, slow phone: largest content 3.81 s to 3.44 s, layout shift 0.078 to 0.0095.
- *Owner decision:* the moving pictures before sign-in never rest, and WCAG 2.2.2 asks for a way to stop them. They can rest after a few rounds, or a tap on the fox can pause them.
- *Open:* measure the blur layers of the header and bottom bar on a real mid-range Android phone. The sign-in library (61.6 KB) is still part of the first files.

**26 December 2026 — corrections from the five reviewers, first three groups.** Five sessions looked for faults in the joined redesign, and one session per group checked each point again and corrected the real ones, with a test where a test can see it. Joined so far: iPhone and iPad (19 points), money, reminders and policies (19) and the audit (24, of which 8 wait for the owner or for new pictures). Everyday journeys, and accessibility and speed, follow.

- *Already wrong on the live site, corrected here:* a payment typed with a comma for the cents could be recorded 100 times too high; the currency of an invoice could change after a payment; Aries turned written euros and dollars into the home currency; one account could stop everyone's repeating invoices; "Return to sign-in" erased a Free account's invoice without a question; an invoice from Aries could replace a client's own design.
- *Database, before the merge and with the owner's yes, in this order:* `20261226011000`, `20261226012000`, `20261226013000`, `20261226020000`, `20261226041500`, `20261226043000`. `tools.delete_account` needs `20261226020000`.
- *iPhone, starting and leaving.* Every new invoice goes through `DraftStart` (`.startsDraft($start)`). `AppRoute.newInvoice` starts one, `.openInvoice` goes on with the open one. `LockWindow` covers the app and keeps the page below it alive. `LeaveButton` asks before anything on the device goes.
- *iPhone, new.* Items from a CSV, text or .xlsx file (`ItemSheet`, `SheetFile`, `ImportItems`; the rules are those of `lineImport/table.ts`), two-factor authentication (`AuthenticatorDesk`, `TwoFactorSettings`), its own question before AI designs (`AiConsent.Use`), reading a large copy of the account in parts (`RecordParts`, as in `lib/personalRecords.ts`).
- *The question before AI designs* is now the same in every app: once for the words of a chat, once for designs and backgrounds (`AiUse` in `lib/chatStore.ts`, `useAiConsent(owner, use)`), with a switch for each in Settings. Setup's *Create with AI* asks it too. People who used AI designs on the web before are asked once more. The note under the message bar is gone, because the question says it.
- *Aries* reads a sentence the same way on every platform. The examples both sides test are in `contracts/messages/requests.json`.
- *Greeting on iPhone and iPad.* The words beside the fox were never visible: since iOS 26 the bar gives a button with its own style no more room than its icon. They have a definite width now (`Welcome.room(onPage:)`), and `testTheGreetingStandsBesideTheFox` looks for them in the picture itself.
- *Reminders.* A client's stop counts for every record with the same number or chat, and only START from there takes it back. `take_message` finds what is due through an index. Rules: [message channels](message-channels.md).
- *Policies.* Terms `2026-12-26.2`; privacy, retention and deletion `2026-12-26.3`. A test keeps the fingerprint of each published text, so a changed text needs a new version. `Core/PlatformWords.swift` leaves out what is about another mobile platform on the iPhone; `tests/test_apple_base.py` fails when one of its rules no longer fits.
- *Stores.* `PrivacyInfo.xcprivacy` lists 13 kinds of data. App Store Connect needs the same answers: Other User Contact Info and Other Data Types are new. `tools/store_check.py` refuses the old store pictures until they are made again and looked at (`--looked-at`).
- *Pages behind a client's link* use `public_page` in `services/api/public_pages.py`, which limits tries per running copy. Add a firewall rule at the host before follow-ups or reminders go on.
- *To see on a real iPhone and iPad:* the lock over an open sheet, the Mail window and the keyboard; adding and removing an authenticator while an invoice is open.
- *Not on the iPhone yet:* connected accounts and Message apps. Build them before those services go on.

**26 December 2026 — real invoices are live (#59).** Approved by the owner. `20261226010000_real_invoices.sql` went to the live database at 17:53 UTC and the structure equals the tested one. The merge is `c908385`, deployed as `dpl_BiwaYsEdXryEAQBgsz9PnxYJLYyE`, and the live site was checked. Way back: `dpl_21KTSQkzapeNx3Myv5WpSaWKGVzi`, only until somebody has saved an invoice with a title of their own. Android signed `Vayad-android-107.aab`. TestFlight still waits for the owner's `APPLE_CERTIFICATE_KEY`.

**26 December 2026 — iPhone and iPad: what the first run on a Mac showed.** GitHub's simulators ran the finished app for the first time. 432 of 433 tests passed on each device. All 416 pictures were looked at, and these points are corrected. Their own run on the Mac passed all 433 tests on both, at `ecfe8f2`.

- *The failed test.* `NativeAccount.startFresh` made the open invoice without the service of its account, so the first total went to the ordinary service. Both are the same in the app people use. `SessionTests.testTheInvoiceAsksTheServiceOfItsAccount` holds it now.
- *iPad.* The five places stand at the bottom, as the contract asks. At the top Clients, the bell and the gear had no room. `RootView` gives the tabs the narrow layout, and the pages keep the real one.
- *Small ones.* Countries are listed by name. Long names in the comparison of plans wrap. Apps on a client's page stand in even, centred rows (`CentredTiles`). Every switch is green, and a line with a switch is a `SwitchRow` (`Shared/Rows.swift`), which leaves no gap below it. An invoice without a date shows only when it is due.
- *Sign in with Apple* is white on a dark page, also after the app changes its look (`.appleButtonLook(whileOpen:)`).
- *Tests.* The pictures of the search wait for the answer. The simulator can hold the app for ten seconds while it looks for a keyboard.

**26 December 2026 — boxes, sheets and sizes on the web and Android, second round.** Four sessions looked at the pictures by area and reported 66 points. One session corrected them, and another took new pictures at five sizes, light and dark, with ordinary and very long content. All 66 are closed. Only Chromium was used, no real phone.

- *Sheets.* `.sheet:has(.sheet-foot)` keeps the focused field, and what is wrong with it, above the fixed button.
- *Undo.* The note has one stylesheet, `automation/undoNote.css`, and stops above the tools and tabs.
- *The sliding pill* measures parts of a pixel and from middle to middle (`lib/glide.ts`), so it also fits in a sheet that is still opening.
- *The reminder map* counts steps and clients apart (`--steps`, `--columns`). Four clients fit at 320 px.
- *Email addresses* go through `components/ui/Address.tsx`, which breaks them at the @ or a dot. `LinkRow.sub` accepts a node.
- *Errors.* One shared rule turns a wrong field and its line red. `StepProblem.tsx` brings the message of a reminder into view.
- *Known:* at 320 px with text at 200% the Review button is half under the message bar until the page moves a little.

**26 December 2026 — iPhone and iPad: the last parts joined, and every box, field, sheet and size checked.** Two separate sessions compared the app with the web app and reported 55 points; all are corrected. Checked on Linux only: a type check of the screens, 355 tests of the core, 4,382 reminder texts. **Nobody has seen the new screens yet.** The simulator pictures come with the pull request; look at the names with `-small`, `-side`, `-large` and `work-long`.

- *Sheets.* The main button of a form stands in one shared foot, `.formFoot` (`Features/WorkParts.swift`), above the keyboard. Put only the button and what went wrong in it. On a phone lying on its side it steps away while someone types.
- *Width and fields.* `.readingWidth()` (`Shared/Components.swift`) keeps lists and forms readable on an iPad. `.searchPage()` (`Shared/Fields.swift`) is for long lists to choose from. Every field uses `.fieldBox()`, see [the iPhone base](iphone-base.md).
- *Clients.* The directory and the search read `phone` from `workspace_clients`, as the web app does. No database change.
- *Print* moved from the review bar into its menu.
- *Designs in the chat.* "Add a background" uses `POST /api/v1/designs/background`, only with Premium and `ai_backgrounds_configured`. It sends the look, the kind of business and the colours, nothing else (`Core/DesignPictures.swift`, `Features/ChatDesigns.swift`). Tried with made-up answers only.
- *Ready to send.* "Edit the message" changes one reminder before it goes out. `MessageDesk.check` runs first, so a paid invoice or an old plan sends nothing.
- *Shared cases.* `contracts/messages/cases.json` and `VayadTests/Fixtures/message-cases.json` stay the same; `tests/test_apple_work.py` compares them.
- *Privacy.* `PrivacyInfo.xcprivacy` lists 11 kinds of data, never for tracking. App Store Connect needs the same answers, see `store/README.md`.
- *Linux only:* a few test runs stop in Linux's own networking library (`FoundationNetworking`). Run them again.

**26 December 2026 — reminders a business lets Vayad send itself, all switched off.** The owner asked for sending on as many apps as possible. A business connects its own Telegram, WhatsApp, LINE, Semaphore or Twilio account, the client agrees on `/#reminders/<key>`, the person turns on "Send for me" after seeing every text, and a job every 15 minutes sends each reminder at most once. No real service has been contacted. Overview, the owner's steps and costs: [message channels](message-channels.md).

- *Database.* `20261226020000_message_channels.sql` only adds. It goes to the live database shortly before its merge, with the owner's approval. Two fingerprints in `draft-release-check.sql` changed, because export and deletion of an account cover the new records.
- *Settings.* All are missing by default, see the [runbook](production-runbook.md#4-secrets-and-configuration-). The sentences for the policies come first, one way at a time.
- *On a client's page* a plan offers "Send for me" while `message_apps` in the capabilities isn't empty. A reminder that Vayad sent says what the app answered, never "You sent it" (`PlanCard.tsx`, `message-apps.spec.ts`).
- *Not there yet:* the iPhone and iPad app has no Message apps page. A client's yes or stop shows in "Send for me", not on their profile.

**26 December 2026 — reading from right to left.** Names, invoice numbers and the arrow of a picker stood on the wrong side in Arabic, Persian and Urdu. `base.css` now lets a name keep its own direction while it stands where its lines start. No language is offered yet.

**26 December 2026 — every box, placeholder, sheet and screen size.** The owner asked to audit them again in all features. A crawler opened every page, sheet and menu at nine sizes, also with very long names, text at 200%, right to left, a free account and the demo, and measured what was cut, overlapped, too small or too wide. The rules are in [frontend quality](frontend-quality.md#boxes-placeholders-and-sizes-owner-26-december-2026).

- *Text.* 187 sizes of their own in 36 CSS files now use three tokens, and the smallest is 12 px. It was 10.5.
- *Boxes.* Pickers and dates look like every other field. Fields in setup no longer stretch on a low screen.
- *Room for long content.* `longAmount()` in `lib/format.ts` marks a row whose amount needs its own line on a phone. On Home and on the paper, long names, numbers and email addresses pushed the page sideways; they wrap now.
- *Kept that way* by `sizes.spec.ts`.

**26 December 2026 — the wording release (#59), checked before going live.** A separate session looked for faults in this release and found 19. Each was checked again, fixed and given a test where a test can see it.

- *Numbers.* The database (`number_parts`, `number_after`) and the web app (`features/invoices/numberRule.ts`) count by one rule: the last digits, but not a year at the end. A number with no room left can't stop the daily run of repeating invoices; that copy is made without a number. Numbers sent before the account counted, or sent unsaved, are counted on the device, and the higher count wins. **iPhone:** `Core/InvoiceNumber.swift` needs the same rule, 422 in place of 409, and an empty next number.
- *Sending.* When a browser keeps the other app closed, the sheet says so and offers a link; before, it said "Opened". Not tried in a real Safari. A changed or paid reminder closes with its reason. With two clients of one name and no matching email address nobody is guessed, nothing is saved to either, and no reminders are offered. The phone number on the invoice goes before the client list.
- *Reminders.* Start works the dates out again after midnight. Opted-out clients aren't shown as started. Home says when reminders couldn't be loaded. An invoice without a client can't add one without a name.
- *Release.* The merge follows the database update within minutes: until then a new invoice with a used number can't be saved in the version that is live. After somebody saved a title of their own, the version before this one can't open that invoice, so correct forward then. See the [design](../superpowers/specs/2026-12-26-real-invoices-design.md#order-of-a-release).
- *The iPhone's bell.* When a client's reply arrived in the same moment as a payment, the bell kept its red mark although the page was open: `NoticesView` waited for the count, which it sets back to zero itself. It waits for the list now (`NoticeStore.ids`). `ShellScreensTests` waits until the page has everything, and `close(_:)` in `ScreenPictures.swift` lets go of a window, because the app in a hidden one took the request to open Notifications.
- *Browser tests with a made-up sign-in.* The test service rightly answers such a sign-in with 401, and Vayad then locks itself, as it must. Now `emptyAccount(page)` in `helpers.ts` answers for the private reports; call it before a test's own routes.
- *Not ready to switch on:* `supabase/proposals/personal-summary.sql` counts saves and archived invoices; its README says what to change first.

**27 December 2026 · Invoice models · Codex.** [Model and artwork guide](invoice-models.md). The new server variable is set in Vercel Production and Preview. Only a deployment containing `template_models` in `services/api/designs.py` reads it. The older live service still uses the shared route. The new route requests free JSON for templates and cannot retry on a paid model. Backgrounds remain separate, billed only on a request. Check the model ID, price filters, Premium gate and saved PDF before rollout. No migration, permission, consent screen, provider key or owner switch changed.

**26 December 2026 — first release of the redesign is live.** #58 merged as `2c29752`, approved by the owner. Before the merge its six updates went to the live database (`20261225090000` to `20261225123000`); the structure equals the tested one and no record changed. Vercel deployed it by itself as `dpl_21KTSQkzapeNx3Myv5WpSaWKGVzi`; the fallback is `dpl_D3BU7TcAgxPyxz6hLZ8u1nwRVo65`. `release_check.py production` passed, there were no runtime errors, and the film, the start page, the policies and help open on the live site. The Android bundle was signed (`Vayad-android-106.aab`). The TestFlight build stopped: Apple refused to share its certificate again, now without `APPLE_CERTIFICATE_KEY`. `tools/apple_signing.py` therefore also tries the **iOS Distribution** kind when **Apple Distribution** is full, and the first job says what the Apple team has before a Mac is used. It needs the owner to save `APPLE_CERTIFICATE_KEY` again; not tried with Apple yet. Not tried live: a signed-in journey, a paid AI answer. The entries below that name a part still to come belong to the second release: real invoices, reminders that start from the map, sending with any app, the remaining iPhone screens, countries and languages.

**27 December 2026 — TestFlight audit, Codex.** See the [release checklist and upload evidence](app-builds.md#testflight-audit-on-27-december-2026). The dedicated `codex/testflight-preflight` branch starts at `c908385`. Read the PR for its current SHA and CI results. Recheck both store IDs and the owner's signing access before any main push. The last real archive failed during export. No IPA was submitted. Synthetic delivery and simulator tests cannot prove Apple has granted access. A merge starts a production deployment and the protected Apple job. Keep the database work on the separate redesign branch and server model choices on the template branch.

**25 December 2026 — One Vayad redesign.** The owner asked for easier navigation, a better header, an automation builder, premium invoices with the logo blended in, up to three payment methods, Aries as one assistant, softer settings, complete legal documents, more message channels and an iPhone app that follows Android. The contract for all of it: [design](../superpowers/specs/2026-12-25-one-vayad-design.md).

- *Real invoices on every page of the web and Android app.* The Invoices page reads `GET /api/v1/personal/invoices`: All, Due, Overdue, Paid and Archive, a search and 50 at a time. A new invoice takes the account's next number (`nextNumber.ts`); a used one offers the next free one. The title is the person's own (`TitleSheet`, 40 characters). An invoice that is sent, printed or made into a PDF is saved first, so its number is taken. `tools/words.ts` lists every text that says draft, estimate or provisional, and `words.spec.ts` fails when one appears. Names in the code, the database and the API keep `draft`. That Vayad doesn't register invoices with a tax authority is said once in Settings, Help and the terms, not on the page.
- *One set of words for a page, its PDF and its email.* `invoice_words.py` gives dates, amounts and the names of the sums (`day_of`, `amount_of`, `sums_of`). Before, the Standard PDF printed `2026-12-26` and `128500.00` and called the sums by other names than the screen.
- *Automation starts real reminders.* "Start reminders" above the map shows each unpaid invoice of the chosen clients with its dates and starts them (`features/automation/`). On the day a reminder is ready under "Ready to send" and the person sends it from their own app; Vayad does not send it. The map says Off, "On for N invoices" or Paused, and the plan is kept on the device (`vayad.reminder-map.`).
- *iPhone and iPad shell.* Header, tab bar, search, Aries and Notifications follow the web app's order, words and icons. The bell pushes `NoticesView` with Back and the tab bar. `Core/Notices.swift` holds the rules, `Core/ChatDisk.swift` keeps up to 20 chats for an account, encrypted and outside backups. **Accept when** the pictures `shell-notices`, `shell-notices-dark` and `shell-notices-large` show the page with Back and the tab bar. **Open:** `settled_at` in `MessagePlan.Step`, and the iPhone's invoices with the new words.
- *The introduction says invoice.* The line is "Aries turns one line into an invoice." in `scenes.ts` and `IntroScene.swift`; the narration, the score and the Apple film were made again from it.
- *The logo behind the text is drawn as lines.* The owner's report, 26 December: a detailed logo became one grey block behind the title and the total. The mark was the logo's filled outline. Now `edges` in `design_art.py`, `logoLines.ts` and `LogoLines.swift` draws a line wherever neighbouring colours differ, and all three must pass `contracts/templates/logo-lines.json`. Without a coloured corner the title stands on clean paper, and nothing runs under the total. Checks: `test_design_pdf.py`, `customise-design.spec.ts`, `DesignTests.swift`.
- *Android shares with any app.* `InvoicePdfPlugin.share` opens Android's own share window with one PDF or a text. `SharedFiles` lends the file through a `FileProvider` that reaches only `cache/shared/`, in a folder of its own, removed after an hour. `utils/androidShare.ts` offers it to the page as `navigator.share`, so `ShareStep`, `SendFlow` and `PdfSheet` need no Android case. Android doesn't tell which app was chosen, so "Did you send it?" stays the source. Check on a phone: Gmail, WhatsApp and Files.
- *Real invoices, the server part.* The owner's decision, 26 December: no "draft" or "estimate" for people, and no disclaimer on the paper. [Design](../superpowers/specs/2026-12-26-real-invoices-design.md). `20261226010000_real_invoices.sql`: one number belongs to one invoice (`invoice_number_used`, answered as 422 with words; older apps repeat the same request after 409), a copy from a repeating invoice gets the next number, and `GET /api/v1/personal/invoices` and `/next-number` (`personal_invoices.py`) list invoices as Due, Partly paid, Overdue, Paid or Archived. `document_title` in the saved content is the person's own heading, "Invoice" when empty (`invoice_words.py`); it is on both PDFs, the email and the file name. Vayad still doesn't register an invoice with a tax authority: the app says that once in Settings, Help and the terms. An accountant should confirm which words a country requires.
- *Browser tests have their own job.* The 885 tests no longer fit in the 35 minutes of `verify`: GitHub stopped seven runs before the end, so two failing tests stayed unseen. `browser (1)` to `browser (4)` in `invoice-foundation.yml` run all of them, a quarter each, and `verify` keeps the rest. Both tests were at fault, not the app: one read the network of the test machine (`first-load.spec.ts`), one scrolled before the editor had loaded (`layout-regression.spec.ts`).
- *"Choose clients" shows the person's own clients.* The owner's report, 26 December: the automation map read only the clients of a shared business, so an account without one saw an empty window. `collection.ts` now takes a `Place` (a business, or `id: null` for the person's own rows), `useWorkspaceOptions` says `whose` list it is, and `ScopePicker` offers "Add your first client" when there is none. Row security already limited those rows to their owner. Groups and folders stay with shared businesses. Check: `own-clients-plan.spec.ts`. The iPhone's `Features/PlanSheets.swift` needs the same choice.
- *iPhone: invoices, home, clients and automation follow Android.* Saved drafts, the editor in the web's order, Review with the service's PDF, designs side by side with "Use this" and Customise, up to three payment methods with a QR code from a photo, the camera or a link; Home, the client pages, the automation map with a plus on every line, recurring invoices and reminders that are ready to send. Free keeps one draft, now also after the app closes: `Core/DraftDisk.swift`, erased on sign-out. Every other page opens a draft through `.startsDraft($start)`, so an open one is never lost. The app now carries `premium-art.json` and the two heading fonts, and asks for the camera only to read a payment code. Not tried on a real iPhone.
- *PDF artwork was too strong.* `design_art.py` set the opacity before the colour, and ReportLab puts it back to full when a colour is set, so a watermark meant at 12% printed solid. The colour carries the opacity now. This also affects the version that is live today; the merge corrects it. Check: `test_artwork_behind_the_text_is_as_faint_as_on_the_screen`.
- *Faster first load.* The first script is 358 KB in place of 415 (before compression), and the site 4.6 MB in place of 6.5. The legal texts load when one is opened (`features/settings/PolicyLinks.tsx`; if that fails it links to the public page). `styles/reading.css` is the one source of the reader's look: the app imports it and `tools/publicPages.ts` writes it for the public pages. `tools/fontPreload.ts` asks for the two first fonts at once, and `styles/currency.css` has the currency signs in 6 KB. `components/ui/Fox.tsx` picks the small or the large picture. `tools/prepare-branding.py` still checks every original file, but no longer copies 2 MB of unused mascot files into the site and the Android app. Checks: `first-load.spec.ts`, `test_importer.py`.
- *Notifications are a page.* The owner's choice, 26 December: the bell opens `#notifications` with Back and the bottom menu, no pop-up. `features/notifications/NotificationsPage.tsx` replaces `NotificationsSheet`; `useNotices` is unchanged for its readers. The iPhone follows with a pushed page. *Back:* a dialog that was just closed no longer swallows the next press (`topDialog`). Checks: `notifications.spec.ts`, `phone-back.spec.ts`.
- *Greeting in the header.* `shell/Greeter.tsx`: the fox (`public/fox/face.webp`, cut from the approved `welcome.webp`) in front of the sun, or of the moon in the evening, unless the business has a logo. Beside it "Good morning" and the first name. After 3.6 seconds the small line says what `useNotices` knows: "2 overdue", "1 due soon" or "All caught up". It says nothing about payments while Vayad hasn't looked or the bell hides them. An email address is never shown as a name. The iPhone app still needs the same.
- *The base of the iPhone and iPad app.* The web app's icons drawn in Swift, Vayad's colours and Nunito, shared pages, rows, buttons and states, and a request for everything the service offers. [How to build on it, and which part owns which file](iphone-base.md). The screens themselves follow in the next round. Run `node tools/export-ios-icons.mjs` after an icon or colour of the web app changes. The checks on this computer cover the code without Apple's frameworks (123 tests); the SwiftUI code is compiled by the Mac checks only.
- *Aries, terms and AI reports.* `POST /api/v1/assistant/chat`, `/terms` and `/report` (`assistant_chat.py`, `assistant_cards.py`, `assistant_provider.py`, `assistant_report.py`). Chat and terms use the owner's switch `help`, the shared circuit and OpenRouter with `data_collection: deny` and `zdr`. Answers are checked on the server and again in the app, and no card acts by itself. `useAiConsent(owner)` keeps the choice on the device. Reports need `20261225090000_ai_reports.sql` before the merge; they go after 180 days or with the account, are in the personal download, and the console shows them without a name. A free account can report a design. AI help is switched on for the live site, so the merge starts sending chat text to OpenRouter for people who allowed it.
- *Privacy requests, account deletion and export.* `20261225110000_privacy_cases.sql` adds the due date, the hold, a deletion that works, the full export and the record of accepted terms. Apply it before the merge; the order is in [controlled release](controlled-release.md#releasing-privacy-requests-and-account-deletion). `python -m tools.delete_account REQUEST_ID` only looks unless `--carry-out` is given, and the live service also needs `--live` and a typed phrase; it has run only on throwaway databases. Disconnecting a personal Gmail mailbox now withdraws Vayad's access at Google; business mailboxes still only lose Vayad's copy. Confirming with Apple in a browser stays off until the Apple keys, `VAYAD_PUBLIC_ORIGIN` and the return URL are set. `TermsLine` on the sign-in form records which terms were shown. `test_open_routes.py` lists every address that answers without a session.
- *Two findings from that work, fixed.* `20261225113000_daily_recurring_worker.sql`: repeating drafts looked switched off for most of the day, because the check expected a run in the last 15 minutes and the job runs daily. A PDF now stops after 60 pages, so a draft of blank lines can't keep the service busy for seconds.
- *A day's limit on email (SEC-15).* `20261225123000_daily_email_limit.sql`: each account can send 50 emails to at most 20 different people from Vayad's address in 24 hours, and 200 from its own mailboxes. The claim that stops a repeat is also the count, so `VAYAD_MAILBOX_DATABASE_URL` is now needed for email from Vayad's address too. The recipient is kept only as a scrambled code, for a day. The owner can change the numbers. Before sending is switched on: a separate Resend domain and key for invoices, so sign-in codes keep working.
- *Still open from that work.* A limit on the pay-date page (SEC-16), withdrawal for business mailboxes, and the iPhone's due date and hold.
- *Sample names, the owner's choice.* Where a made-up business or person is shown to people, it is "NasrinAI Software Development" and "Dirk": the film (`EXAMPLE` in `scenes.ts`), the store pictures (`store/world.py`, both capture scripts, `store/art/paper.ts`), the listing texts and the example sentence on iPhone. The N with a dot is only a letter, not a logo of the owner. The store pictures themselves still have to be made again.
- *Introduction film, second version.* One shot of 45.6 seconds that never cuts: the fox, the message, the sheet and its designs, the Automation map, and the plane home. `scenes.ts` holds every time and word, `routes.ts` the camera and what flies, `timeline.ts` one clock that plays, holds and winds all of it. The map is the one of the Automation page, box for box, as the owner asked with a picture of it; `film.spec.ts` compares its words and rows with the real page. The light stands still at each circle until the circle is full, then the icon rings. It starts with a card that offers "Play with sound", because a browser lets nothing sound before a tap.
- *Its sound.* `public/film/score.m4a` (music and effects, made by `tools/film/score.py` from the same times, no samples) and `voice.m4a` (Kokoro 1.0, voice `af_bella`, Apache 2.0, each line directed by itself). Both are as long as the film. When a word or time changes, both are made again. **Open:** listening on a real phone, also with the silent switch on.
- *The film on iPhone, iPad and Mac.* `tools/film/picture.mjs` draws every frame of the website's stage into `apps/apple/Vayad/Resources/Film/introduction.mp4`, with the sound in it. The app plays that file (`IntroReel`) behind its own words and buttons (`IntroWords`, `IntroControls`), so all devices show the same film. **Whenever the film's picture, times or sound change, make this file again**; `tests/test_introduction.py` compares the words and times, but it can't see the picture. Reduced motion, VoiceOver and Switch Control get one finished picture per scene. **Open:** a real iPhone, with the silent switch on and during a call.
- *Next: languages and countries.* The owner asked for every language that can be done well, Bisaya included, and more countries. What is built and in which order: [design](../superpowers/specs/2026-12-25-languages-and-countries-design.md). In the code, but not in the app yet: `contracts/markets/regions.json` (250 countries and areas with currency, date order, languages and calling code, made by `tools/generate_regions.py`; Kosovo is in the catalog) and `lib/i18n` with `tools/languages/wrap.ts` (the English text is the key, one small file per language in `contracts/languages/`).
- *Settings and help.* Six sections, search with everyday words, one purpose per page, Back on each. Help, reporting a problem and service status are open to Free accounts, also in the app (`paidSettings` in `lib/entitlement.ts`). `PaymentMethodsPanel` and the shared `LogoutDialog` replace the copies settings had. Help has 27 answers in `contracts/policies/documents.json`, shared by the app, `/support` and the iPhone app.
- *Policies.* Version `2026-12-26.2` covers Terms, Privacy, retention and account deletion. The second version of that day describes real invoices, planned reminders and chats that stay on the iPhone; the terms now say what the page no longer says about tax authorities. The date a reader sees comes from the version (`components/ui/readingText.ts`). **Release together:** the texts describe `20261225110000_privacy_cases.sql`, the chat with Aries and its Report button, so they must not go live without them. Sentences about provider contracts and record periods wait for facts from the owner. No lawyer has reviewed the texts, and no address was added. Open points for the owner, a lawyer and an accountant: `docs/vayad/legal-readiness.md`. Store answers: `store/README.md`. **iPhone:** `PolicyDraftView.swift` must work out its date from the version.
- *Header, Back and Android.* `shell/Header.tsx` has the bar of the main pages and of the inner pages; `PageBar` takes `title`, `note` and `action`. Android's Back calls `window.vayadBack()`: `true` means handled, `null` no Vayad page, otherwise the app goes to the background. `public/theme.js` runs before the first paint. Acceptance: compile the Android app and run `emulator-smoke.sh`; with Dark chosen on a light phone the start screen is black and the clock is readable.
- *Automation builder.* `features/automation/PlanEditor.tsx` is the one editor for collection plans: a plus adds a step before the due date, between the later steps and after each outcome. The service accepts 2 to 12 steps in date order; day 7 and day 30 always stay. New plans keep messages between 09:00 and 20:00, at most 3 in 7 days, 20 hours apart (`collection_plan.py`). `Step.channel` is left out for email, so approved plans keep their exact bytes. `channels.py channel_ready()` says whether an automation can send with an app: today email only, and a step for any other app is held, never turned into an email. Apply `20261225100000_extended_collection_plans.sql` before it goes live. **iPhone:** `ReminderPlan.swift` still expects four steps.
- *Templates, payment methods and setup.* The Templates page is a carousel with "See all". Customise saves to `profile.design`; `TemplateSpec.backdrop` is new and left out when unused. `features/payments/` reads a QR picture on the device only (`qr`, MIT, no eval or wasm). When Premium ends, saved methods stay in the profile and the draft but are not sent or printed. Setup has five steps, two on Free.
- *Sign-in flight.* Two SVG drawings and one set of keyframes replace `three`, which is removed with its part of `tools/policyPlugin.ts`.
- *Premium invoices.* The browser (`PremiumInvoice.tsx`, `Artwork.tsx`, `Payment.tsx`) and the PDF (`design_pdf.py`, `design_art.py`) draw one layout: every block has the same place on all eight designs, the total is twice the size of the item amounts, and the logo is 13 to 15% of the page width. Its colours and shape become part of the artwork, without a plate behind it. `contracts/templates/premium-art.json` holds the artwork for both.
- *Payment methods.* A profile and a draft hold up to three: name, details and an optional QR code, stacked in one column. Rules in `services/api/payment_methods.py` and `features/design/scan.ts`, checked against the same cases in `contracts/templates/invoice-cases.json`. They need Premium on the server. A draft without them keeps exactly the bytes it had.
- *Terms and policies.* `policies`, up to 1000 characters, in the profile and the draft. Printed on Standard and Premium.
- *Reminders in other apps, the core only.* `20261225120000_message_reminders.sql` adds how a client can be reached and plans of up to 12 messages for one unpaid estimate. `GET/POST /api/v1/personal/messages` says which message is ready, for Premium accounts. `features/send/{message,links}.ts` writes the reminder and opens WhatsApp, Messenger, Instagram, Viber, Telegram, LINE, SMS or email with it, checked against `contracts/messages/cases.json`. Nothing is sent from the service, and no screen uses it yet. What each app allows: [message channels](message-channels.md). **Apply the migration to the live database, with the owner's approval, before merging.**
- *Back.* `PageBar` and `BackButton` replace every other way back, and `navigate()` records where each inner page was opened from.

**25 December 2026 — released.** #55 merged as `bd95582`, approved by the owner. Vercel deployed it by itself as `dpl_2c1VtGbAuhhvpzX4siE7NbeyANAn`; the fallback is `dpl_FnV4W3ZQSqxfExiXRxh3GpTegdMJ`. `verify` and every other check passed at `597fbe3` except the iPhone and iPad jobs, which never got a Mac. `release_check.py` passed on the live site. Nothing changed for customers.

**25 December 2026 — app builds in GitHub Actions.** The owner asked for an IPA that uploads itself to TestFlight and an AAB to download. Setup and use: [app builds](app-builds.md).

- *Files.* `.github/workflows/iphone-testflight.yml` and `android-aab.yml`, `tools/app_release.py` (checks the keys before a build starts and writes Xcode's export options), `apps/apple/scripts/archive.sh`, `testflight.sh` and `check_entitlements.py`, `apps/android/scripts/sign.sh`, `make-upload-key.sh` and `prepare-sdk.sh`.
- *Signing.* Apple signs with a certificate it keeps itself. The archive is built unsigned and given a local signature that carries the entitlements, because Xcode copies them from there at export. `check_entitlements.py` stops the upload if Sign in with Apple or an App Group got lost.
- *Mac retry* now also covers the newest TestFlight build, only when it never got a Mac.
- *Checked.* The token signature against openssl, a made-up upload key from creation to a signed bundle, and the workflow files with actionlint. The iPhone job of Mobile verification now builds the release archive.
- *First run on `main`, 25 December.* The key was accepted and the app was built, then Apple answered `Cloud signing permission error`. The owner then saw Admin access in App Store Connect. Either another key is saved in GitHub, or Apple refuses the key.
- *Way around it.* With the optional secret `APPLE_CERTIFICATE_KEY`, `tools/apple_signing.py` finds or makes one store certificate for that key, makes the profiles, and Xcode signs with them. It never revokes a certificate. Without the secret nothing changes. The iPhone job of Mobile verification practises it on a Mac with a made-up certificate.
- The Android run stopped because its keys were not saved yet.
- *Not checked.* A successful signing and upload with Apple, and a bundle signed with the owner's key.

**25 December 2026 — store pictures and texts (#58).** The owner asked for headers and assets for the App Store and Google Play. Files, fields and how to make them again: [store/README.md](../../store/README.md).

- *What there is.* App Store header and search picture, screenshots for iPhone (two sizes) and iPad, the Google Play icon, feature graphic, phone and tablet screenshots, and both listing texts. `tools/store_check.py` checks sizes and wording, and `tests/test_store.py` runs it.
- *How the screens were taken.* `store/apple/StoreScreensTests.swift` opens the real `RootView` in Apple's simulators with made-up server answers from `store/world.py`. It is copied into the test target only by `store/apple/capture.sh`. The Android ones are the same web app in Chromium, not an Android device.
- *Two faults found on the way and fixed in the web app.* The page shrank while a dialog loaded for the first time (`.dialog-wait` took a place in the layout), and Import stood 6 pixels past the invoice card.
- *The reminder plan.* The owner asked for the automation preview in the pictures. It is picture 4 in every set, with "Preview only" in the caption. `store/world.py` serves the same plan and dates as the service, and `services/api/tests/test_store_world.py` compares them, so a change to `group_collection_rule` or the schedule fails that test until the pictures are made again.
- *Before a review is requested.* Premium can't be bought in the app, and most pictures show Premium features. In-app purchases come first.
- *Found while photographing, not fixed.* `AppRouter.shared` is one for the whole app. With two Vayad windows open on an iPad, the window that takes a widget's or Siri's request may not be the one in front. In the tests, a window that had been closed took the request meant for the next one. Acceptance for a fix: with two windows open, a widget tap opens the invoice form in the window that comes forward.
- *Open.* The chosen tab on iPad is yellow text on light grey, which is hard to read. It is the owner's call, because the menu must not change without them.

**25 December 2026 — release of #57 and #53, approved by the owner.** No database update for either.

- *#57, app build fixes.* Merged as `3d9162d`, live as `dpl_7RA42avpLnBoUQWAPsAbyW2zmuAz`. The first iPad check failed because the simulator needed over four minutes to start the app. The one repeat passed.
- *#53, iPhone widgets, Siri and bell.* Merged as `5575b7d`, live as `dpl_D3BU7TcAgxPyxz6hLZ8u1nwRVo65`. The merge gave exactly the files that passed every check at `34e2374`. The live site serves policy version `2026-12-24.1`, which a lawyer still has to check. The deployment to go back to is `dpl_7RA42avpLnBoUQWAPsAbyW2zmuAz`.
- *Android.* The owner's upload key works. The first signed bundle is `Vayad-android-103.aab`. Nobody has uploaded it to Google Play or installed it yet.
- *iPhone.* App Store Connect accepted the key, but Apple refused a new certificate: `You already have a current Distribution certificate or a pending certificate request`. Nothing was uploaded. The owner either lets Apple sign, without `APPLE_CERTIFICATE_KEY`, or revokes an old certificate that no app needs.

**25 December 2026 — release of #56, approved by the owner.** The app builds. Merged as `09e9f37`, live as `dpl_9pHDBVDEGhC9QXRTsggT2oSX1CUA`, no database update. The live health and capability answers named that commit. The deployment to go back to is `dpl_2c1VtGbAuhhvpzX4siE7NbeyANAn` (#55).

**24 December 2026 — owner decision.** A merge to `main` now goes live by itself: `vercel.json` deploys `main` to production and no other branch. Apply a pull request's database updates to the live database before merging it. Steps: [how a merge goes live](controlled-release.md#how-a-merge-goes-live).

**24 December 2026 — release of #51, approved by the owner.** Includes `20261223150000`, `20261223180000`, `20261223210000` and `20261223230000` on the live database, and online draft saving through `vayad_draft_login`. Invoice email, mailboxes, follow-ups, draft deletion online and the Home summary stay off. The owner accepted the Pillow audit failure (CVE-2026-137940, no fix published) and, for the web only, the two Mac jobs that found no free runner. The iPhone job must pass before any App Store build.

**24 December 2026 — released.** #52 merged as `901e723`, approved by the owner. Vercel deployed it by itself as `dpl_imafifZBWEJgEB6UDQr5VDoUTrKw`; the fallback is `dpl_CW8fdFZFCitf3KtXyNQEDXRmqPmc`. Every check passed at `ccc03fe` except the iPhone and iPad jobs, which GitHub cancelled because no Mac was free. As the owner had agreed, the merge used their passes at `1aa9191`, because nothing under `apps/apple` or `contracts` had changed since. The site, terms, privacy policy, health and capabilities answered 200, and email, mailboxes and follow-ups are off. No signed-in journey was tried on the live site.

**24 December 2026 — Apple sign-in on the web.** Apple now recognises the Services ID `com.nasrinai.vayad.web`: its sign-in page opens, where it answered `invalid_client` before. A complete sign-in has not been tried. If it fails after the Apple page, check that the secret saved in Supabase was made for this Services ID. Apple's secrets last six months at most.

**24 December 2026 — introduction film (live since #54).** The owner asked for a cinematic introduction for new users. No database update is needed.

- *What it is.* Five scenes on a dark stage before the welcome page, about 28 seconds: `apps/web/src/features/film/`. One sheet of paper stays in shot, is written, restyled and planned, and folds into the Vayad plane. It moves only `transform`, `opacity` and `clip-path`, and loads as its own file.
- *When it plays.* Once per device (`vayad.film.seen`), on the public page, or before setup for someone who signs in from a link. Never on a sign-in, policy, deletion or payment-date link, and not when **Startup animation** is off. If it cannot be downloaded, the app opens as usual. **Settings › Motion & sound › Watch the introduction** plays it again.
- *Controls.* Skip, Pause, Next, taps, swipes, arrow keys and Escape. With reduced motion the scenes are still and wait for the person.
- *What it may say.* Only what works today. Reminders carry a Premium tag, and nothing mentions sending, collecting or automatic emails while those are off. `film.spec.ts` checks that the example message really becomes that draft. Change the words in `scenes.ts` and `IntroScene.swift` together: `tests/test_introduction.py` compares them.
- *iPhone and iPad.* A native version in `IntroFilm.swift`, `IntroStage.swift` and `IntroPieces.swift`. Its second scene shows the invoice form, because the app on `main` cannot turn a message into a filled-in draft. #53 can, on devices with Apple Intelligence; when #53 is brought up to date, show the message there only when `DeviceReader` is ready.

**25 December 2026 — released.** The owner approved the database update and the merge. `20261224120000_open_estimates.sql` was applied to the live database first. The live schema then matched a fresh build of all 29 migrations, no rows changed, and only `vayad_draft_api` can call the function. #54 merged as `1de0d4f` at the tested head `94ae343`. Its main check and iPhone check passed. The iPad job got no Mac, so the owner accepted the iPad pass at `7eced25`, with the same Apple files. Vercel deployed it by itself as `dpl_FnV4W3ZQSqxfExiXRxh3GpTegdMJ`; the fallback is `dpl_imafifZBWEJgEB6UDQr5VDoUTrKw`. On vayad.nasrinai.com the new script and styles are served, and `/api/v1/personal/receivables/alerts` asks for a sign-in instead of returning 404. Email, payments, mailboxes and follow-ups are still off. Nobody has checked the bell from a signed-in account on the live site.

**25 December 2026 — iPhone and iPad checks in GitHub Actions.** The owner asked why these checks keep needing someone to fix them. The Swift tests were not the cause.

- *Cause.* `xcode-27` is GitHub's only label with Xcode 27.2, and GitHub is short of those Macs. It drops a job that gets no machine within 15 minutes, with no steps and no machine name. That happened to 58 of 110 Mac jobs between 22 and 25 December, and others [report the same](https://github.com/actions/runner-images/issues/15291). `macos-26` stops at Xcode 26.6, so changing the label does not help.
- *Fewer Macs.* The reminder check runs on Linux. `tools/mac_checks.py plan` skips a Mac when exactly the same Apple files passed on this commit or one before it in the last 6 days, and links to that pass in the run's summary. `INPUTS` in that file lists what counts as an Apple file. Together these would have saved 57 of the last 128 requests.
- *Asking again.* `mac-retry.yml` runs after Mobile verification and asks again, up to 12 tries, only for jobs that never got a Mac. It stops when any test really failed, the pull request has a newer commit or it was closed. **It works only from `main`**, because GitHub runs `workflow_run` files from there. It holds `actions: write`, never checks out the pull request and uses no secret.
- *Reading the result.* A skipped `apple` job means "same files, passed earlier", not a new pass. Open **macs** in the run to see which one.
- Checks: `tests/test_mac_checks.py`. The rules were also replayed on six real runs. The retry itself cannot be tried before it is on `main`.

**24 December 2026 — gliding highlight (live since #54).** The owner asked for a pill glide on buttons where it fits. No database or API change.

- *One piece.* `components/ui/Glide.tsx`, `glide.css` and `lib/glide.ts`. Put `<Glide to="pointed"/>` or `<Glide to="chosen"/>` last inside a group of buttons and set `--glide` to the colour. Only `clip-path` and `opacity` move, so the pill can change size without losing its round corners.
- *Pointed at.* The header capsule, the chat sheet's capsules and the pop-up menus. The pill follows the mouse or keyboard focus. A lifted finger leaves nothing behind.
- *Chosen.* Every `Segmented` control, theme, policy tabs, payment days, pay dates, the three AI designs, and business or personal use. The pill exists only while it moves; at rest the chosen button wears its own colour. It replaces `.segmented-thumb`, which was switched off wherever tabs wrapped onto two rows.
- *Changed looks.* Payment days, the AI designs, and business or personal use now share one track instead of separate boxes. The other groups look the same at rest.
- *Policy tabs in Settings* no longer rebuild the page when you switch (`viewKey` in `App.tsx`).
- *Left alone.* The dock already glides and was not to change. Single buttons, lists and design tiles have nothing to slide between. The iPhone app uses Apple's own controls.
- Reduced motion switches the slide off. High contrast outlines the choice instead.
- Checks: `glide.spec.ts`, and the first test in `template-designer.spec.ts`.

**24 December 2026 — header and notifications (live since #54).** The owner sent a picture of one glass capsule holding an open magnifying glass, an outline bell and a solid gear, and asked for notifications.

- *Header.* Search, Notifications and Settings share one capsule at every width (`.header-actions` in `shell.css`), with a 1px edge. `SearchSoft` is an open lens again and `BellSoft` is new. `SettingsSoft` keeps its six wide teeth. The wide search box on tablets and computers is gone; Ctrl or ⌘ and K still opens search. The dock is unchanged.
- *What the bell shows.* `features/notifications/`. Saved estimates that are overdue or due within three days, client replies and follow-up problems once follow-ups are on, and an unfinished draft on this device. Only the first two raise the red dot. It never mentions a payment or a delivery that Vayad cannot see.
- *Server.* `GET /api/v1/personal/receivables/alerts` decides what is overdue, for subscribers only. It reads `vayad_private.read_open_estimates`, added by **`20261224120000_open_estimates.sql`: apply it to the live database before merging.** It is one read-only function and changes no rows. `GET /api/v1/personal/receivables` comes with it for the iPhone app. Both started in #53, and this branch has the newer version: when #53 takes `main`, keep the files from `main`.
- *Seen marks.* Opening the list marks everything as seen under `vayad.seen-notices.<owner>` on this device. They leave with the account's other device records. Revising an estimate does not announce it again; a new due date does.
- *Settings › Notifications* now shows for every subscriber and controls the bell. Home's sample card follows the same switches.
- *Not done.* Alerts while Vayad is closed need Apple's and Google's push services, which are not set up. The iPhone app has no search across the whole app, so its header shows the bell and the gear only.
- *iPhone and iPad.* `Core/Notices.swift` and `Features/NoticesView.swift`: Apple's own bell next to the gear, with a red badge while something is new, and a list that opens the client. From iOS 26 the badge is Apple's own toolbar badge with the number of new alerts, because toolbars there draw symbols in one colour. It asks the same service every five minutes while Vayad is open. Seen marks leave with the sign-in.
- Checks: `notifications.spec.ts`, `test_receivables.py`, `supabase/tests/open-estimates.sql`, `NoticeTests.swift`, `PhoneScreensTests.swift`.

**24 December 2026 — lighter blur at the bottom.** The owner asked for less opacity from the top of the message bar to the end of the screen. In `shell.css`, `.bottom > .edge-blur` now starts 2px above the message bar instead of 34px, blurs up to 6px instead of 24px, and has a 10% veil. The header and the chat sheet are unchanged. `layout-regression.spec.ts` holds these values.

**24 December 2026 — Pillow (CVE-2026-137940).** Pillow 13.0.0 can crash the process when `ImageMath` divides a crafted image by -1. Vayad never used `ImageMath`, and `services/api/__init__.py` now stops it from loading at all. `test_image_library.py` runs the crash and failed before the change. The fix is on Pillow's main branch and 13.1.0 is due on 2 January 2027. The owner approved an audit exception for this one alert on 24 December (`--ignore-vuln CVE-2026-137940` in `invoice-foundation.yml`). When 13.1.0 is pinned, remove the exception, the block and its test.

**24 December 2026 — released.** #51 merged as `db3c58f`. Vercel deployed it to production by itself as `dpl_CW8fdFZFCitf3KtXyNQEDXRmqPmc`; the fallback is `dpl_G6NTLa26P4VebVdSgzoHfMHn4RPX`. On the merged commit's branch head, `7ffe0ae`, only the Pillow audit failed, and the iPhone, iPad and preview jobs passed. On the live site the status part of `tools/release_check.py` passed, `complete_drafts_configured` is true, and email, mailboxes and follow-ups are off. The tool could not finish by itself: its anonymous GitHub read met a rate limit on a shared address, so `main` was confirmed with a signed-in read. Nobody has yet saved a draft from a signed-in account on the live site.

**24 December 2026 — iPhone: Apple Intelligence, widgets, Siri and staying signed in (not live).** Approved by the owner. Design: [iPhone, Siri and widgets](../superpowers/specs/2026-12-24-iphone-siri-widgets-design.md). It builds on #54, so #54 goes first.

- *Database.* `20261224120000_open_estimates.sql` adds one function that only reads. Apply it to the live database, with the owner's approval, before merging.
- *Server.* `GET /api/v1/personal/receivables` in `services/api/receivables.py` adds up what clients owe. The app never adds money itself.
- *Sign-in.* `Core/SessionVault.swift` keeps the renewal token in a Keychain item that needs a passcode, stays on the device and opens after Face ID, Touch ID or the passcode. An open session renews while Vayad is in front. When it ends, the draft waits for the same person. Signing out erases the sign-in and the widget file.
- *One sentence.* `Core/AppleInvoiceReader.swift` uses Apple's on-device model. `Core/InvoiceIdea.swift` keeps only values found in the typed text and asks about the rest. The person taps **Review invoice**, and an open draft is replaced only after a yes.
- *Owed.* Home shows **Owed to you**, and a client opens to a read-only page. Payments and designs stay on the web.
- *Widgets and Siri.* `VayadWidgets/`, `Shared/`, `Features/VayadIntents.swift`. The widget file has counts, and amounts only when allowed. It never has a name or a sign-in.
- *Policies.* Version `2026-12-24.1` describes all of this. A lawyer still has to check it.
- *Owner.* Create the App Group and the widget App ID, and make new profiles: see `apps/apple/README.md`. Then try Face ID, the widgets, Siri and Apple's model on a real iPhone. None of those can run in the unsigned simulator checks.
- Checks: `test_receivables.py`, `open-estimates.sql`, `SessionTests.swift`, `InvoiceIdeaTests.swift`, `OwedTests.swift`, `PhoneScreensTests.swift`, `test_native_release.py`.

**24 December 2026 — chats, message bar and the invoice's mark (not live).** The owner asked for these. No database update is needed.

- *Message bar.* No strokes. Enter adds a line and only **Send** sends: `components/ui/useMessageField.ts`.
- *Chat sheet.* `features/chat/`. The menu is at the top left, history and new chat at the top right. The sheet fits above the keyboard. Chats stay on this device under `vayad.chats.<owner>` and are cleared with the other device records.
- *Design.* **Design** opens a design chat in the same sheet. It replaces the separate designer and calls the same endpoints, with the same plan checks and picture allowance.
- *Logo or name.* Setup asks for a logo or **Use name**, and the first review of an invoice asks for a name when there is neither. Without a logo the name prints larger and the boxed letter is gone. `PremiumInvoice.tsx`, `InvoicePaper.tsx`, `design_pdf.py` and `pdf_document.py` follow the same rule. The server still accepts a draft without a name, so older saved drafts open and print; emailing already refused one.
- *iPhone and iPad.* `ChatSheet.swift`, `ChatStore.swift` and `LogoPicker.swift` use Apple's own sheet, menu and photo picker. The message bar is system material rather than glass, because glass always draws a rim, and Send is always in view. The logo is redrawn at 256 pixels and stays in memory with the draft. Aries is still offline there and cannot make new designs.
- *Not done.* The Swift code compiled and its tests passed on the iPhone and iPad simulators at `4da095b`. `ChatScreensTests` takes pictures of the native sheet on each Mac run. Nothing was tried on a real phone.
- Checks: `message-bar.spec.ts`, `chat-sheet.spec.ts`, `template-designer.spec.ts`, `invoice-mark.spec.ts`, `test_design_pdf.py`, `ChatStoreTests.swift`, `ChatScreensTests.swift`, `InvoiceMarkTests.swift`.

**22 December 2026 — owner decision.** A second reviewer is no longer required. Entries below that wait for independent review do not block a merge or release. See [AGENTS.md](../../AGENTS.md).

**22 December 2026 — merges.** The owner approved merging #43, #45 and #44 in that order. #43 merged as `c5e9fd7`. Merging does not deploy: `vercel.json` keeps Git deployments off. #45 merged as `ead2519` with #44 inside it, after WebKit and the full Apple job passed. Its one failing check was the Pillow audit (CVE-2026-137940). No deployment started.

**22 December 2026 — live database, read only.** The Vayad project is in `ap-southeast-2` (Sydney, Australia), not Singapore, so the Privacy Policy now says Sydney. The live schema was at migration 019 and matched the repository exactly.

**22 December 2026 — live update, part 1.** With the owner's approval, Claude Code saved a private copy of the Vayad tables in schema `vayad_backup_20261222`, then applied 10 migrations, `202612090020` to `20261214043850`. The recorded SQL is byte-identical to `main`, and the live structure matches the rehearsal (625 of 625 items). No rows were lost. `20261214043845` paused one repeating rule, as designed, because its source is an older partial draft. The copy holds personal data: remove it, with the owner's approval, once the update has settled, and before any account deletion is completed. It does not protect against losing the project.

**23 December 2026 — live update, part 2.** With the owner's approval, Claude Code applied the 11 migrations from `20261215033100` to `20261222123000` and gave both existing accounts one year of access, until 23 December 2027. The live structure matches the rehearsal (674 of 674 items). No rows changed. New accounts have no access record, so they cannot save clients or drafts online until one is added.

**Applied since, 23 December 2026, approved by the owner.** `20261222211000_personal_contact_deletion.sql` and `20261223050000_owner_console.sql`, plus one `console_owners` row for the owner's account. The live structure matched a rehearsed build (711 of 711 items) and row counts did not change. The files in `supabase/proposals/` still wait for an owner decision.

**23 December 2026 — released.** With the owner's approval, Claude Code deployed `main` at `5b6e2de` as `dpl_BrosWeETfhfVnrrvGevZZ24AY89U`. The home page, privacy policy, terms, health, capabilities, settings status and template list returned 200 from `vayad.nasrinai.com`, and the API reported that revision. The previous deployment, `dpl_3cgJJwqfzssP4ne9GKQM8rGtax9G`, is the fallback. No signed-in journey was tested on the live site.

**23 December 2026 — invoice-only pictures and Email to client (not live).** The owner asked for three things:

- *AI pictures.* Only for invoices, and ten a calendar month (UTC) for each account. `require_invoice_look()` checks the description before any paid picture. `20261223150000_monthly_background_allowance.sql` counts each picture made and gives back a request that made none. Apply it before deploying this code: the new server reads the count from it. Template designs still have no Vayad limit.
- *Email to client.* `services/api/invoice_email.py` sends one confirmed draft through Resend. The message shows pictures of the attached PDF's own pages, so it is the person's template exactly, and `email/preview` returns the same pictures for the sheet. It is off until `VAYAD_INVOICE_EMAIL_ENABLED=1`, `VAYAD_RESEND_API_KEY` and `VAYAD_INVOICE_EMAIL_FROM` are set. It shares the Resend quota with sign-in codes. Nothing has been sent to a real mailbox yet.
- *Own mailbox.* A person connects Gmail, Outlook, Yahoo, iCloud Mail or another mailbox in Settings › Connected Accounts and picks it under **From** in Email to client. Design: [personal mailboxes](../superpowers/specs/2026-12-23-personal-mailboxes-design.md).
  - Gmail and Outlook use OAuth with permission to send only. The others use an app password over TLS, on port 465 or 587 and to public addresses only. Access is encrypted with the mail credential keys and bound to the owner and mailbox.
  - `20261223180000_personal_mailboxes.sql` adds the tables, the `vayad_mailbox_api` role and its functions. Apply it, create the login `vayad_mailbox_login` with only that role, then set the variables in the [runbook](production-runbook.md). Without them the mailbox screens do not appear.
  - An unknown result is never sent again by itself. The person sees **Send again** after a warning to check their Sent folder.
  - The older Gmail and Outlook code for business workspaces is separate and unchanged. When both are set up, its list appears under **Business reminders**.
  - Not done: Google and Microsoft app registration and Google's verification (owner), a real provider test, outbound SMTP from Vercel, and withdrawing Google's grant at Google on disconnect. Vayad deletes its copy only.
  - Checks: `test_mailbox_*.py`, `personal-mailboxes.sql`, `tools/verify_personal_mailboxes.py`, `mailboxes.spec.ts`, `email-invoice.spec.ts`.

- *Automatic follow-ups.* After emailing an invoice from their own mailbox, a person can choose **Follow up**. Vayad sends up to three reminders, reads that client's new emails just before each one, and pauses, waits 7 days or goes on. Design: [automatic follow-ups](../superpowers/specs/2026-12-23-automatic-follow-ups-design.md).
  - Screens: `apps/web/src/features/followUps/`. The section at the top of Automation shows only when `/api/v1/capabilities` returns `follow_ups_configured`. The page to accept is `AcceptReading.tsx`. Changing its words needs a new `VERSION` in `services/api/follow_ups.py`, and everyone accepts again.
  - Client's page: `/#pay-date/<token>`, chosen in `main.tsx` before any account gate. It calls only `/api/v1/pay-date/lookup` and `/choose`. The token stays after the `#`, so it is not in server logs.
  - `client_mail.py` is the only file that reads mail. It needs one client address and a date. `client_reply.py` decides with fixed English and Filipino rules, and no AI.
  - `20261223210000_automatic_follow_ups.sql` adds the tables and the role `vayad_follow_up_runner`. `vercel.json` runs the job every 15 minutes and raises the function limit from 30 to 60 seconds.
  - Policies described this from version `2026-12-23.5`. A lawyer still has to check them, the page to accept and the client's page.
  - Not done: Google's approval and yearly security assessment for `gmail.readonly`, a real mailbox test, outbound mail ports from Vercel, and follow-ups in the self-service export (a privacy request covers them).
  - Checks: `test_follow_ups.py`, `test_follow_up_runner.py`, `test_follow_up_choice.py`, `test_client_*.py`, `automatic-follow-ups.sql`, `tools/verify_personal_mailboxes.py`, `follow-ups.spec.ts`.
- *Client pages.* A client opens to what they paid and owe, their estimates, activity and settings. Saving a draft makes its design that client's default. `20261223230000_client_profiles.sql` must be applied first, and complete draft storage must be on for the history and the default design.
- *Look.* Content blurs under the header and dock instead of meeting a solid band, switches follow iOS, and empty screens show the mascot.

**23 December 2026 — Apple sign-in on the web does not work: the owner has to fix it at Apple.** Vayad's request and the Supabase settings are correct. Apple's page answers `Invalid client` (`invalid_client`) for `com.nasrinai.vayad.web`, the same answer as for an ID that does not exist. It recognises the App ID `com.nasrinai.vayad`. In Apple Developer, register the Services ID `com.nasrinai.vayad.web`, turn on Sign in with Apple, and set primary App ID `com.nasrinai.vayad`, domain `zeuvupohuhhmlwhcomnb.supabase.co` and return URL `https://zeuvupohuhhmlwhcomnb.supabase.co/auth/v1/callback`. The secret in Supabase must be made for that Services ID and expires after six months at most. Then repeat the request: Apple's page should name the app and show no error. On 24 December the owner approved adding the iPhone app's ID to the live Supabase setting, which now reads `com.nasrinai.vayad.web,com.nasrinai.vayad`. Keep the website's ID first. Through the Management API, send the whole list in `external_apple_client_id`: sending only the additional IDs replaces the website's ID.

The same change keeps a centred tagline inside angled headers, on screen and in the PDF. It was printed white on white.

**Found after that release: AI is off on the live site.** The server logs `AI switches unavailable (OperationalError)`, and the database shows no login attempt from it. Every server connection trusted only the system certificate list, but Supabase signs its database certificates with its own authority. A local server signed by a private authority gives the same refusal. The live design quota tables have never recorded a call, so AI had not worked on the earlier release either. The fix trusts Supabase's published certificate (`services/api/supabase-ca.crt`), allows 5 seconds to reach Sydney and logs the kind of failure without the host or login. It needs a deployment and the database update below. Afterwards, `ai_assistant` and `ai_designs_configured` should be true in `/api/v1/capabilities`. If they are not, the log names the next cause. The same fix is needed before online drafts, repeating drafts, mail or payment storage are turned on.

**23 December 2026 — no Vayad AI limit.** The owner decided that Vayad sets no request limit of its own and that OpenRouter's credit, key and rate limits apply. The empty daily budget on the live database refused every request. `20261223090000_provider_ai_limits.sql` removes the daily budget check and the limit of six an hour per account, and drops `console_set_ai_limit`. The owner's switches and the 90-second pause after three provider failures stay, and requests are still counted for 24 hours. A provider reply of 402, 429 or a spent-budget 403 is shown as the AI service reaching its limit. Without a Vayad limit, one account can use up the whole OpenRouter allowance, so set a limit on the key there.

**23 December 2026 — #50 released, AI design and help on.** With the owner's approval, Claude Code merged #50 as `079e650`, applied `20261223090000_provider_ai_limits.sql` to the live database and deployed `main` as `dpl_7FQvQKYugeeea52ox2vXdX2Jyewi`. The live structure matched a rehearsed build (709 of 709 items) and the counts of drafts, clients, users and access records did not change. The home page, policies, health, capabilities and settings status returned 200 at that revision, and the terms, privacy and retention pages show no postal address. `dpl_BrosWeETfhfVnrrvGevZZ24AY89U` is the previous deployment, but it still shows the address. No signed-in journey was tested.

The certificate fix works: the server now reaches the database. The database pooler then refused it with `password authentication failed for user "vayad_design_api"`, because the password in `VAYAD_DESIGN_QUOTA_DATABASE_URL` did not match the login. With the owner's approval, Claude Code replaced that password in the database and in Vercel and redeployed the same commit as `dpl_CR2R6V9Wbc73tQNo6pmoSBrfZpr3`. `/api/v1/capabilities` then returned `ai_assistant` and `ai_designs_configured` as true. No paid AI request has been made, so the OpenRouter key and models are untested.

The owner then asked for an image model. Production now has `VAYAD_OPENROUTER_IMAGE_MODEL=google/gemini-3.1-flash-lite-image` and `VAYAD_BACKGROUND_GENERATION_ENABLED=1`, and the `backgrounds` switch is on in the live database (set directly, so the console history has no line for it). OpenRouter listed no model with PDF output on this date, so the PDF exporter stays Vayad's own and needs no setting. The two other database URLs saved around the same time, for repeating drafts and collection, have not been tested and may need the same.

**23 December 2026 — #46 merged** as `f658b6b` after both Apple jobs passed. Its one failing check was the Pillow audit (CVE-2026-137940). No deployment started.

## 23 December 2026: drawn glass, magnifying dock and provider logos

- **Glass.** `@moerat/liquid-glass` 0.1.0 (MIT, exact version, no dependencies, first published 19 December) draws the
  dock's lens, composer, create menu and plan cards. `components/ui/glass.ts` holds the one scene. It loads after the first
  screen, only with a real graphics chip, and stops for reduced transparency or Liquid Glass off. Everything else sees the
  plain frost. The Android app shows the same web build.
- **Security policy.** Unchanged. `tools/policyPlugin.ts` swaps the parts of the package that the policy refuses (blob
  worker, style element, style attributes, `data:` icons) and stops the build if a new version moved them. It also fixes
  three's SVG renderer, which left the paper plane black on the live site. `security-policy.spec.ts` opens the production
  build under the real policy.
- **Dock.** Owner direction (23 December): the icons, highlight and bar stay as they were; only a press or slide changes.
  `shell/useDockLens.ts` lifts a glass lens over the highlight, enlarges the icon, follows the finger and settles. The lens
  is a separate layer (`.dock-lens`) with its own copies of the icons, so the bar at rest is untouched. A test compares the
  bar with and without drawn glass, pixel by pixel.
- **Readable.** Text on glass keeps 4.5:1 over a fully white or black page at the default clarity (tested). The Settings
  slider is now Clarity; the old refraction value is ignored.
- **Logos.** Gmail and Yahoo show their logo, Outlook shows the Microsoft logo. Microsoft's trademark page requires a
  licence for product icons such as Outlook's. iCloud Mail keeps a plain mail icon.
- **To check.** Frame rate and battery on real phones: tests here draw in software.

## 28 December 2026 — account recovery and erasure

The final migration passed three isolated upgrade paths. CI now includes the SQL fixtures. Recheck native exports for the new recovery screenshots. The server worker and web client remain release blockers.

Read the [branch handoff](account-recovery-handoff.md) before changing the worker or unlocking the release. The recovery migration and Apple changes are staged for review. The production database has not been changed. Keep this PR in draft while service, client and rollout checks remain open.

## 23 December 2026 — Owner console

Executed by Claude Code at the owner's request. Open it from **Settings → Owner console**, or `#settings/console`.

- **What it changes.** Premium access for an account (add a month, add a year, end), the three AI switches, and the status of privacy requests. Each change adds a line to a history that the console cannot edit.
- **Who can open it.** Only accounts in `vayad_private.console_owners`, and only with a two-factor session (`aal2`). A database operator adds an owner; no function does. Every function checks again, so the web entry is only a shortcut.
- **What it never returns.** Invoices, drafts, clients, payment details or user IDs beyond the account list. Emails, sign-in dates and access end dates are visible to the owner.
- **AI switches.** Server settings still decide what can run. The switches decide what does, and the database checks them again when it reserves a paid call. Backgrounds start off.
- **Stale screens.** Access and request changes send the value on screen. If it has changed, nothing is saved.
- **Limits.** Access can run at most three years ahead. Store purchases need their own records before they write to `subscription_entitlements`, or a purchase and a gift could overwrite each other.
- **Checks.** `supabase/tests/owner-console.sql`, `owner-console.spec.ts`, `test_designs.py`.

**Left to do:** turn on two-factor for the owner's account. The migration, the owner row and the console are live.

## 23 December 2026 — Aries designs templates and backgrounds

Executed by Claude Code. The owner decided that Vayad's AI is mainly for building custom invoice templates and backgrounds through OpenRouter.

- **Designer.** Templates has a **Design your own** entry when `ai_designs_configured` is true. A person describes a look, gets three templates and can add a background to each. Premium applies the result. Aries and the composer menu open the same designer.
- **Templates.** `DesignBrief.description` is up to 240 characters and refuses email addresses, links and long numbers. The model returns the strict `TemplateSpec`.
- **Backgrounds.** `POST /api/v1/designs/background` uses OpenRouter's Image API with zero retention required. The service re-encodes the picture, crops it to A4 and lightens it until the text contrast passes, then returns a WebP. Each picture waits for its own button.
- **Storage.** `BusinessProfile.background` and `DraftPresentation.background` hold the picture. A logo and a background together stay under 400,000 characters. No migration is needed.
- **Readable first.** `clear_content` fades artwork to 14% behind the text column, and drawn watermark shapes are 12%. The picture keeps its colour in the margins only.
- **PDF.** OpenRouter accepts PDFs as input and does not make them, so Vayad draws the PDF itself. `design_pdf.py` prints the same artwork, palette, background and totals as the page on screen, on as many pages as the draft needs. **Download draft PDF** now covers custom designs on the web and Android.
- **Policies.** Version `2026-12-23.4` describes connected mailboxes and app passwords. Since version `2026-12-23.3` the policies have no postal address: the owner does not publish a physical address, so do not add one. Contact is by email. Version `2026-12-23.1` removed the "Draft for review" label by owner decision and describes the new AI use. See [legal readiness](legal-readiness.md).

Turned on for the live site on 23 December 2026 at the owner's request. No request has been made to OpenRouter's image service yet. Tests use stand-ins, so real output quality is unknown until the first paid image.

## 22 December 2026 — Separate Macs for iPhone and iPad checks

Executed by Claude Code, following Movo's `ios-build.yml`. The `apple` job now runs once per device family on a fresh `xcode-27` Mac, so the check names are `apple (iPhone)` and `apple (iPad)`. The iPhone job also compiles the Mac app. `boot_simulator.py` limits the simulator start to 450 seconds and restarts it once after a stall. Tests never retry. A newer commit cancels the older run. Codemagic still tests both families in one build. Movo's manual and push triggers and ad hoc signing were not copied: Vayad's safety test forbids those triggers, and Vayad keeps its sign-in in memory. The first hosted run is still outstanding.

## 22 December 2026 — Disconnecting Apple on account deletion

Executed by Claude Code. `POST /api/v1/account/deletion/apple` takes the deletion request ID and Apple's one-time code, exchanges the code and stores the refresh token encrypted for that request. `supabase/proposals/apple-deletion-grant.sql` accepts only the account's own Apple identity, erases the token on cancellation, and blocks completion while a token remains. `tools/disconnect_apple.py` revokes it during a reviewed deletion.

Not live: no Apple key is set, the SQL is not applied to any hosted database, and no request has been made to Apple's real service. Tests use a stand-in for Apple. `AppleDisconnectRow.swift` offers the confirmation on an open deletion request to accounts that use Apple, and shows the manual steps when the route returns 503. The Swift code has not been compiled here; the hosted Apple job must build and test it. No alternative exists yet for people who signed in with Apple but request deletion on the web or Android; they get the manual steps.

## 22 December 2026 — Deleting a saved client

Executed by Claude Code. `ContactDialog.tsx` lets people delete their own contact after one confirmation, on the web and Android. Free contacts leave the device. Premium contacts need migration `20261222211000_personal_contact_deletion.sql`, which allows deletion of a person's own private contacts only. Shared business contacts are refused. Until that migration is applied, the app reports that the contact was not deleted. It has not been applied to any hosted database. The Apple app has no delete action yet.

## 22 December 2026 — #44, #45 and the legal drafts combined

The owner asked for everything to be merged once implemented and safe. This branch carries #45, the head of #44 (`6710c1a65`) and the legal drafts, so the hosted checks test the code that will reach `main`. Merging it completes #44 as well. A merge does not deploy: `vercel.json` keeps Git deployments off.

## 22 December 2026 — Legal drafts and disclosures

Executed by Claude Code. The public policies are rewritten as version `2026-12-22-review.10` and stay review drafts. [Legal readiness](legal-readiness.md) lists the confirmed facts and who does each remaining item.

- **AI designs need a choice.** Setup sent the design brief without asking, and the generator is on in production. `DesignBrief.use_ai` now defaults to false, and the service never contacts the provider without it. Setup offers **Create with AI** with a short notice when `ai_designs_configured` is true.
- **Licences.** `tools/make_notices.py` builds `public/third-party-notices.txt`, linked from Help & About. Regenerate it whenever a shipped dependency changes.
- **Logos.** Eight unused brand logos and the Outlook icon are removed. Outlook uses a plain mail icon (replaced on 23 December).
- **Weather.** The credit names CC BY 4.0, and redirects are followed as MET Norway asks. The content policy still limits the host.
- **Apple privacy manifest.** It now lists user content and diagnostic data, and no longer claims product interaction or performance data.
- **Prices.** The owner decided to use store pricing. Purchase screens must show the localized price from StoreKit and Play Billing, with no price in our code.
- **Plan table.** Free shows email support. Automation is described as drafts and previews.

## 22 December 2026 — Android tap read as a long press

Executed by Claude Code. The hosted Android smoke test failed three times at the same step: on #43 at `9ae11e3`, and on #45 at `111cd74` and `5e2e917`. The screenshot from `111cd74` shows the word "Sign" selected on the **Sign in** button, with Android's Copy menu open. The test tapped while the Templates screen was still fading in, and the slow emulator treated the tap as a long press.

- Buttons and button links no longer allow text selection (`base.css`), so a slow press cannot select a label on a real device either.
- `apps/android/scripts/screens.sh` returns a tap target only after two fresh screen dumps in a row agree. It does not repeat a tap, so an ignored tap still fails the job.

Tests: `tests/test_mobile_access.py` and `apps/web/tests/local-entry.spec.ts`. The emulator does not run locally. The hosted `android` job passed with the fix at `63e06d8`.

At `63e06d8` all 543 browser tests passed in 19 minutes, but `verify` then hit its 20 minute limit before the audits ran. The limit is now 35 minutes. No test or audit was removed.

## 22 December 2026 — Older queue items checked against the code

Executed by Claude Code on `claude/vibrant-planck-vi2w3g`. Independent review is outstanding. Nothing here is applied to a hosted database.

| Item | Result |
| --- | --- |
| CX22 · Public portal lookups | **Fixed in the proposal.** Every lookup used one budget of 600 a minute, so made-up tokens could lock out genuine recipients. `payment-portal.sql` now recognizes the link first. A genuine link has only its own allowance of 30 a minute. Unknown, expired and revoked tokens share the 600. `supabase/tests/payment-portal.sql` failed before the change. |
| CX26 · Disconnect a mailbox | **Closed by keeping local deletion.** Google's guide says revocation removes every scope granted to the project, so one workspace's disconnect could break the same mailbox in another workspace. Both disconnect dialogs now say how to remove Vayad completely. |
| CX16 · Late invoices | **Already implemented** by `20261219155800_missed_collection_review.sql`. A late candidate goes to review and is never queued for sending. |
| CX6 · Premium designs | **Already implemented** for saved drafts. `personal_drafts.py` refuses a premium design without a verified plan. |
| CX11 · Browser bundle | **Entry chunk reduced** from 675 kB to 349 kB. Supabase is a separate 234 kB chunk that still loads at start. LCP has not been measured on real devices. |

**Codex: review or decide.**

- CX22 uses no client address, so it adds no personal data and trusts no proxy header. It does not stop a flood of traffic. Set an edge rate limit on `/api/v1/payment-portal/lookup` before the portal is opened to the public.
- During a flood, an expired or revoked link returns 429 instead of 404 until the next minute.
- CX25 and CX27 are open security checks. A separate reviewer is optional.

## 22 December 2026 — Close the open points in #45

Executed by Claude Code on `claude/vibrant-planck-vi2w3g`. Independent review is outstanding. Nothing here is deployed or applied to a hosted database.

| Area | Before | Now |
| --- | --- | --- |
| Browser print | The review sheet and Share sheet printed from the cached plan. | `useShareAccess().printWith` runs the same check as sharing. A failed check prints nothing, says so and can be retried. The route, account and document are compared again just before the print dialog opens. |
| Apple Share | `ShareLink` held the estimate text and used the cached plan. | `EstimateShare` gives the text only when the system asks for it. It checks the exact draft revision, reads the identity and plan again, then checks the revision once more. A refusal throws, so the destination receives nothing. |
| Apple amounts | Quantity, price and percentages sent whatever the device's number pad typed. | `DecimalField` accepts the device's own digits and separator. Grouping and another region's separator are never guessed: the service refuses them, and the field keeps what was typed. |
| Repeated refunds | One refund sent under two event IDs was applied twice. | Sandbox events can carry `refund_id`, unique within a provider and merchant. A repeat changes nothing. A repeat with different details stays in review. |
| One invoice in a paused group | A manager could not hold it longer than the group. | Migration `20261222123000_collection_manual_hold_in_group.sql` lets `pause` replace the group's hold with a manual one. A group resume then leaves it paused. |
| CI | A dependency advisory hid every test result. The Apple, Android and forward migration jobs skipped PRs based on #43. | The three audits run last and still fail the job. Both workflows also ran for PRs based on #43's branch until it merged. |

Tests: `apps/web/tests/share-access.spec.ts`, `apps/apple/VayadTests/{DraftExportTests,MoneyTests}.swift`, `services/api/tests/test_payment_review_cases.py`, `supabase/tests/collection-overlapping-holds.sql`.

**Codex: still open.**

- A real provider adapter must map its own refund identifier to `refund_id`. The PayMongo and Maya adapters report paid events only. Without the field, each event still counts as its own refund.
- Apple has no public way to close a system share sheet that is already open. A stale sheet stays visible, but every destination receives nothing. Confirm on a real iPhone and Mac.
- Steps that are not yet due can run if a lapsed plan is renewed. Decide before real sending is enabled.

## 22 December 2026 — Payment review cases

Executed by Claude Code on `claude/vibrant-planck-vi2w3g`, on top of the Share work below. This covers the four [payment cases](next-agent.md#payment-tests-to-write-next) in the handover. Independent accounting review is outstanding. Everything here is simulator code or an unapplied migration.

| Case | What was wrong | Now |
| --- | --- | --- |
| 1 · Overlapping holds | Rejecting a proof restarted reminders while a dispute was open or the mailbox was revoked. Any offline payment, even one minor unit, approved every pending proof. | Only a proof hold ends with its review. A dispute, owner pause or revoked mailbox needs an explicit resume, which is refused while a review is due. `record_owner_payment` approves only the proof named in `proof_id`. |
| 2 · Payment identity | Payments were stored by payment ID alone and events by provider and event ID. A second provider or merchant reusing an ID was dropped as a duplicate or refunded the wrong payment. | Both use provider, merchant and ID, as the sandbox settlement SQL already does. |
| 3 · Early refund | A refund that arrived before its payment was never applied, and its replay returned `duplicate`. | It waits in review, replays return `review`, and it applies once when the payment arrives. The ledger matches in-order delivery. |
| 4 · Group pause | Resuming a group restarted assignments with an open dispute, pending payment or pending proof. Single-assignment resume and the worker's paused hold were already correct. | Migration `20261222110000_collection_group_resume_review.sql` adds the three checks. Those assignments stay paused until a manager resumes them. |

Tests: `services/api/tests/test_payment_review_cases.py` and `supabase/tests/collection-overlapping-holds.sql`. Both CI database chains run the SQL test. The migration changes only the resume condition in `control_group_collection` and keeps its grants.

**Codex: decide or review.**

- **Stopping work after a plan ends.** Keep access closed for now. When a plan ends, the row policies hide the workspace, so `verify_workspace_access` returns nothing and the API answers 401 before it reaches the stop command. The stop functions themselves would accept that manager, but reaching them needs workspace identity and the workflow list to open for lapsed accounts. The lapse already halts work that manager approved: discovery skips it and due jobs fail closed (`collection-plan-guard.sql`). Later steps stay queued and can run if the plan is renewed. Another manager with an active plan can still stop the group. Revisit this before real sending is enabled.
- **Repeated early refunds.** Closed in the simulator by `refund_id`, see above. Check each provider's refund identifier before activation.
- **Holding one invoice inside a paused group.** Closed by migration `20261222123000`, see above.

## 22 December 2026 — Share checks access when content leaves the app

Executed by Claude Code on `claude/vibrant-planck-vi2w3g`, based on #43 at `9ae11e3`. This covers the web half of the first coding task in the [next agent handover](next-agent.md). Independent review is outstanding.

**Before.** Email, WhatsApp, Telegram, Copy and system sharing sent the draft text with no check. The three links also kept the full text in a copyable address.

**Now.** Each choice reads the plan again under the current session, then confirms the account, the device records and the stored draft before anything is handed over. Any failure shares nothing. A lost session, another owner, an ended plan or a replaced draft also closes the sheet. A check that takes over four seconds stops, because browsers drop the permission from a tap after about five. An older plan response can no longer overwrite a newer downgrade.

| Path | Role |
| --- | --- |
| `apps/web/src/features/share/shareAccess.ts` | Runs the check, timeout and cancellation. |
| `apps/web/src/lib/workspace.tsx` | `confirmSubscription` reads the plan and orders overlapping responses. |
| `apps/web/src/lib/draft.tsx` | `assertDraftCurrent` compares the stored draft with the one this tab read or saved. |
| `apps/web/tests/share-access.spec.ts` | Regression cases. |

**Codex: still open.**

- Apple sharing and browser print were closed later the same day, see above.
- Confirm WhatsApp, Telegram and Copy on a real iPhone and Android device after a slow check. Automated coverage here is Chromium only.

## 22 December 2026 — Android build dependency

Integrate #43’s Android lock when rehearsing #44. Both prior locks triggered the same new npm advisory. Keep the strict audit and [compatibility checks](../../apps/android/README.md). Require fresh [#43 checks](https://github.com/nasrinaiv0/vayad/pull/43/checks) and retest on the combined revision.

## 21 December 2026 — resume development

The [next agent handover](next-agent.md) records the local setup reconciliation at `f9a135b`, the Apple update at `6710c1a`, outstanding provider and currency checks, and the order of work. Use the [verification guide](verification-2026-12-21.md) to reproduce the combined source. Read current PR results before relying on any older entry.

The setup header now owns the sign-in confirmation while it is visible. Keep the single timer and single fox when editing either walkthrough. The independent reviewer caught a replay after an immediate Skip. Test both an early exit and the return of progress without moving buttons. Retain #43’s newer account recovery at `93922e9` and #44’s currency precision fix at `6710c1a` in the next integration rehearsal.

Start with the [current handoff](continue.md) and [change map](change-map.md). #42 is merged. #43 requires an account before drafting. #44 adds a signed-in Apple reminder preview. Codex should next verify the provider return in an authorized test build and rehearse both drafts on devices. Review [the evidence and remaining limits](verification-2026-12-21.md) before using older instructions.

## 20 December 2026 — source and database verification

Run the read-only release check only against an authorized deployment. Integration CI must exercise the SQL regression fixture after the PR 35 schema is present. The malformed-response cases use mocks and the SQL tests use disposable databases. Independent acceptance of the final candidate and actual restore evidence remain separate.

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

## Current work

For the signed-in Apple reminder preview, use the [PR #44 implementation and test guide](apple-reminders.md). The Xcode 27.2 type checks passed on `0aa2a47`. Preserve the newer account checks from #43 at integration. The next acceptance step is an interactive iPhone, iPad and Mac review.

**21 December 2026 — Exact reminder balances.** Keep #44 separate from #43. Refresh both branch hashes before repeating the combined rehearsal. Exercise local balances with decimal comma, Arabic digits, zero-, three- and four-place currency scales. The four-currency base and the expanded #43 catalog must both pass. Owner approval is outstanding for all releases. No sending, merge or publication.

Codex maintains this queue and the [work record](claude-completion-record.md) together. Local work on `codex/vayad-experience` starts from draft PR #26 at `3b2d189`. The first local revision is `58e515b`. Check the exact local commit and hosted status separately.

| Area | Integration point | Acceptance |
| --- | --- | --- |
| Sign-in and motion | `AutomationFlight`, `threeFlight`, `EmailCode` | The folded plane visits all four steps and returns continuously. Code entry stays available. Motion can be paused or started manually. |
| Draft conflict | `InvoiceEditor` | Keep unsaved edits private to the active owner and recover them against the current revision for explicit review. |
| Personal Home | `Home` and the existing summary contract | Separate provisional currency totals and clear stale responses on account change. |
| Optional export | Draft review and Apple template details | Keep download secondary. Honor authentication, layout support and entitlement restrictions. |
| Release | [Release checklist](master-release-checklist.md) | Confirm native builds, hosted provider behavior, independent verification and authorizations before release. |

## 19 December · authentication and mailbox returns

Before commit and draft PR, Codex from 6814b31 adapted the unmerged sign-in parser and fixtures in 6d73a2a. Changes cover account/privateWorkspace, signInReturn, Landing, App, mailReturn and browser tests. Scrub duplicate, malformed or unexpected callback credentials before exchange. Never echo provider text. Reject ambiguous mailbox completions. Preserve PKCE and manual email-code recovery, older expired-link navigation and the five destinations.

Typecheck and production build passed. 46 focused callback, onboarding-hardening and mail tests passed before the layout adjustment. A separate final run on alternate loopback ports passed 45 of 46. The original onboarding assertion expected port 4173 and received the actual alternate origin on 4273. Keep the original check and require a standard-port rerun. Chromium captured the synthetic cancellation screen before and after at all ten requested widths, light larger text and dark standard text, reduced motion, no main horizontal overflow. Single-pass dev-server lab medians for LCP were 1520 and 1598 ms. Maximum observed layout shift decreased from 0.06074 to 0.00031 by rendering the resolved notice on the first layout. 19/20 at or below 2.5 s in each run. No field, INP or full visual acceptance claim. Runtime captures supplied privately. Independent review, real-device provider verification, Apple service configuration, MFA recovery and release approval outstanding. No deployment.

## Historical dependencies

The earlier queue below records original branch context, owners and provider dependencies. Reconcile its statuses with the work record and current source.

- **Source branch:** `claude/final-frontend-production-readiness` (draft PR #22). Each item names the exact
  Claude commit it refers to.
- **Production:** vayad.nasrinai.com serves this branch (owner-authorized deploys on 8 December); check
  `GET /api/v1/capabilities` for what is switched on.
- **Detail and evidence:** [Claude completion record](claude-completion-record.md) (dependency IDs C1–C14).

## Earlier Codex slice

Base: PR #22 at `01410f0a2b33c5d3d168d1b06cf8ffcb4c26c265`. CX2 and CX3 change
`services/api/assistant.py`, its isolated tests, and the server configuration example. Restrict
provider requests to built-in help topics and reserve a shared database attempt before transport.
Use synthetic inputs and a captured transport to verify privacy, disabled admission, exhausted
quotas, closed output validation and redacted logs. Record live activation and provider budget
acceptance separately. Keep the frontend contract and on-device flow available.

## Earlier Codex work

Base: PR #22 at `955baa946e2d4795e80de5b285ac9d05e97a063a`. CX7 adds a
complete-draft export through the existing template renderer, sharing the
snapshot schema and exact calculator. It applies the same verified-session
and entitlement guards, embeds only the validated prepared PNG, disables
cache, and accepts no caller totals. Verify multi-page output, Unicode glyph
coverage, authorization, allocation/rounding display, and generated contracts
with synthetic data before publication. Use browser print for unsupported
scripts or presentation variants. CX9 uses the current personal session
and stored revisions to return a bounded, currency-separated draft summary.

## Queue

| ID | Priority | Status | What Codex implements | Frontend integration | Acceptance |
| --- | --- | --- | --- | --- | --- |
| CX1 | P1 | Open | **Vayad Premium billing and entitlements.** Monthly and Annual plans (owner sets prices and any trial). App Store and Google Play subscriptions (StoreKit / Play Billing, server-side receipt and purchase-token verification) and, if approved, web checkout. `GET /api/v1/entitlements` → `{premium: bool, plan: 'monthly'\|'annual'\|null, status, renews_at, trial_ends_at}`; restore purchases; trial-ending reminder (opt-in); store-compliant renewal disclosure. | `features/premium/Premium.tsx`: `PLANS` config (prices), disabled CTA "Subscriptions open soon", disabled trial-reminder toggle. Codex enables purchase, restore and reminder once the contract exists. Templates premium gating follows CX6. | No client-side unlocks; entitlement only from verified store or web receipts; refunds and expiry revoke access; App Store / Play review checklist. Screen added `60a8ddc`, live previews `fcf1f48`. |
| CX2 | P0 | Implemented; independent and live acceptance pending (C13) | Aries sends only static help topics, using explicitly enabled, approved zero-retention routing. Free text, dates, currency and financial draft inputs stay out of the provider request. | Keep financial prompts in the on-device path and align disclosure, opt-in and tests with the [Claude execution handoff](claude-execution-handoff.md). | Review the static payload and outbound guard independently. Verify the approved source on production before marking C13 closed. |
| CX3 | P1 | Implemented; operator budget and monitoring pending (C12) | Aries now shares the design account/hour and global daily reservations and provider circuit. A disabled or unavailable durable quota blocks provider transport. | Retain on-device fallback for 429/503 and use hourly limit text. | Receipt-backed quota race passed locally. Calculate the approved cost ceiling, verify provider budget alerts and record live acceptance. |
| CX4 | P1 | Source reviewed | `GET /api/v1/designs/collection` returns the checked-in `BUILT_IN` values. The public handler performs no database or provider calls. Web premium access and applying a design remain covered by CX6. | The Premium hero and gallery consume the read-only preview catalog. | Preserve the public catalog response and verify featured previews on the release candidate. |
| CX5 | P1 | Owner/Codex (C14) | **Environment.** Set `VAYAD_SUPABASE_PUBLISHABLE_KEY` to the `sb_publishable_…` key (it holds an image URL); rename `VAYAD_OPENROUTER_MODEL` to `VAYAD_OPENROUTER_MODELS` or remove it. | None; the same-project fallback in `auth.py` (`ca92449`) covers identity until fixed. | Variable corrected; fallback can then be removed or kept by Codex decision. |
| CX6 | P2 | Implemented for saved drafts; review pending | **Template entitlements.** Server check for premium templates (preview vs. use). | `TemplateLibrary.tsx` shows previews and free samples only. | Premium use gated server-side by CX1. |
| CX7 | P1 | Web download implemented. Native sharing requires a verified device flow (C3) | The existing `exportDraftPdf` handles canonical `DraftContent`, preserves the legacy input, and uses server totals. Supports authorized catalog styles and the embedded font's scripts. Browser print covers custom vector designs and additional scripts. | In the share panel, consume typed PDF bytes for web download or native file share. | 50-line Unicode and exact totals verified locally; validate real share paths and visual fidelity on supported devices. [Contract](complete-draft-handoff.md#complete-draft-pdf-download) |
| CX8 | P1 | Sandbox invoice portal candidate implemented; providers pending (C4) | Existing ledger and portal table back manager-only link issuance, expiry, revocation and a read-only lookup. Keep live payments off. | Consume typed [sandbox link and QR contracts](collection-worker.md#sandbox-payment-portal-contract) after acceptance. | Validate the receiving route and verified recipient, then require separate checkout, provider reconciliation and live release evidence. |
| CX9 | P2 | Web summary implemented and tested locally. Hosted acceptance pending (C5) | `GET /api/v1/personal/summary` derives current provisional drafts and counts by currency under verified personal session/MFA. The capability defaults off. | Use the [personal summary contract](complete-draft-handoff.md#personal-home-summary) in Home. | Synthetic restore and two-account isolation passed. Approve the private SQL, configuration, and accurate UI labels before enabling. |
| CX10 | P3 | Implemented and tested (C10) | `services/api/engine.py` labels sample email acceptance as the sample email service. | Keep `activityText()` in `lib/format.ts` while historical summaries may still use the older adapter label. | Synthetic collection test confirms the label and existing delivery semantics. |
| CX11 | P2 | Entry chunk 349 kB; LCP not measured | **Supabase browser client size:** agree a deferral or slimmer client without weakening sessions (entry chunk 675 kB, auth-js dominant). | Claude measures LCP before and after. | Smaller entry chunk, unchanged session security. |
| CX12 | P0 | Owner/Codex (C1, C2, C11, C8) | Migration rollout incl. complete-draft storage; hosted identity acceptance (OTP, Google/Apple, MFA); production email delivery ("We can't send sign-in emails right now" on the owner's phone); `main` branch protection. | UI ready and gated by capabilities. | As in the completion record. |

### From the 13 December PR audit ([full report](pr-audit-2026-12-13.md))

| ID | Priority | Status | What Codex implements | Where | Acceptance |
| --- | --- | --- | --- | --- | --- |
| CX13 | P0 | Tracked development candidate; review pending | Move the functions and tables that migration 019 calls (`require_collection_manager`, `approve_collection_rule`, `invoice_receivable`, `invoice_corrections`, `group_collection_discovery_exceptions`) into tracked forward migrations after 023 without rewriting 019. | PR #24 `supabase/migrations/202612090019_group_collection_workflows.sql:227` | Numbered-only clean install and synthetic 019 upgrade; independent review and production recovery remain required. |
| CX14 | P0 | Done by Claude `edc5791`; review requested | Isolate group discovery from the collection batch and heartbeat (own try/except, logged). | PR #24 `services/api/collection_worker.py:187` | A failing discovery candidate still lets `run_batch` and the heartbeat run. |
| CX15 | P0 | Done by Claude `d1a7f8d` | Error boundary with retry around route and dialog `Suspense`, or keep dock tabs and the offline dialogs eager. | PR #26 `apps/web/src/app/App.tsx:21-33, 247` | Offline or stale-chunk navigation shows a recoverable error, never a blank page; the on-device assistant opens offline. |
| CX16 | P1 | Implemented in `20261219155800`; review pending | Discovery and preview match a window (`due_date` up to `today + 3`, not equal), routing late candidates to review. | PR #24 `20261214043850_cx13_group_collection_discovery.sql:128`, migration 018 `:106` | Missed worker days and late-issued invoices are enrolled or flagged. |
| CX17 | P1 | Done by Claude `edc5791` (engine, worker, migration 023); review requested | Do not record "no client reply" checkpoints for disputed, payment-pending or proof-under-review invoices (SQL and engine). | PR #24 `collection_worker.py:123`, migration 017 `:144` | Profile timeline never misstates a client with an open dispute or pending proof. |
| CX18 | P1 | Done by Claude `d1a7f8d` | Skip the intro after a public page is shown (or only on the first route of the session) and never swallow the first keystroke. | PR #26 `App.tsx:233`, `IntroScene.tsx:23` | Landing → "Create an invoice" opens the editor immediately with input intact. |
| CX19 | P1 | Done by Claude `d1a7f8d` | Treat unresolved identity as part of the boot state before choosing the public landing route. | PR #26 `App.tsx:94` | Returning signed-in users never see the landing page flash. |
| CX20 | P1 | Done by Claude `d1a7f8d` | Do not abort mutating Automation requests on `Activity` hide, or disable the mode switch while saving and re-read after an aborted write. | PR #26 `features/automation/WorkspaceControls.tsx:18` | No silent lost saves or self-inflicted 409s. |
| CX21 | P1 | Decision | Aries scope: either serve the three help topics statically (no provider call) or adopt consented free text with redaction. | PR #22 `services/api/assistant.py` | Owner decision recorded; UI copy matches. |
| CX22 | P2 | Fixed in the proposal, 22 December; review pending | Separate allowances for genuine links and unknown tokens (first proposed as per-client buckets). | PR #22 `payment_portal.py`, `payment-portal.sql` | Token spraying cannot exhaust lookups for genuine recipients. |
| CX23 | P2 | B6, B7, A6 done by Claude (`edc5791`, `d1a7f8d`); B5 open | Minors: preview uses the rule time zone (B5); recurring-draft backlog beyond 50/day (B6); 409/503 → 422 mapping (B7); intro `pointer-events` during fade (A6). | PR #24, PR #26 | As in the audit report. |
| CX24 | P2 | Owner/Codex | Align AGENTS.md §1 and CLAUDE.md role text with the 12 December reassignment; protect `main` (required checks + review); close #23; confirm production should stay on `main` (`835fd04`, Aries off). | Repository | Charter consistent; protection on; owner confirmation recorded. |

## 19 December 2026 · BILL1 · Play test verification

Codex before commit on codex/play-sandbox-verification from 6814b31. [Google Play test purchase assessment](play-billing-sandbox.md) adds play_billing.py and a bounded HTTPS read in provider_http.py. Synthetic lifecycle tests cover monthly and annual plans, expiry, cancellation, grace, malformed responses and wrong account. 421 API tests passed with two warnings, 11 repository tests passed, strict mypy and Ruff passed. Independent review, real sandbox purchases, product configuration and store integration remain outstanding. No live entitlement or deployment.

## Mail integration boundary

The [mail credential foundation](collection-worker.md#private-mail-credentials)
adds authenticated encryption, isolated database roles, one durable refresh
claim and local revocation with active-session assurance.

**13 Dec (owner-directed, Claude built it; branch `claude/email-connections-production`):** connection
endpoints and screens now sit on that foundation. Live sending stays off. The owner's setup steps are in
the [email go-live checklist](email-go-live-checklist.md).

| ID | Priority | Status | What Codex does | Where | Acceptance |
| --- | --- | --- | --- | --- | --- |
| CX25 | P0 | Review requested | **Security review of the mailbox connection slice** before any production database change: `services/api/mail_connections.py` (authorize, complete, list, disconnect, callback), `mail_identity.py` (mailbox from the OpenID token received over TLS from the token endpoint: issuer, audience, expiry, Google `email_verified`; Outlook falls back to `preferred_username`), the `id_token` field added to `ProviderTokens`, and `supabase/proposals/mail-connections.sql` (prepare/list/read/revoke; one live row per mailbox; revoke deletes tokens through the existing trigger). Decide whether Outlook needs Graph `/me` (adds `User.Read`) to bind the sender. | `d1a7f8d`; tests `test_mail_connections.py`, `supabase/tests/mail-connections.sql`, `tools/verify_mail_connections.py` (sandbox provider, PKCE checked, replay, viewer, reconnect, decrypt, disconnect) | Review recorded; findings fixed; then apply the proposals with owner authorization (checklist step 3). |
| CX26 | P2 | Closed 22 December: UI copy kept | Revoke the provider grant on disconnect (Google `oauth2.googleapis.com/revoke`, Microsoft has no single-token revoke: document). | `disconnect()` in `mail_connections.py` | Disconnect also ends the grant at the provider, or the UI copy stays as is. |
| CX27 | P1 | Review requested | Migration `202612130023_collection_checkpoint_open_items.sql` (CX17 database side). Not applied anywhere hosted. | `edc5791`; `supabase/tests/collection-checkpoint-open-items.sql` fails without it | Reviewed; applied with the next authorized rollout. |

**Left for Codex on purpose (13 Dec):**
- **CX13** needs the hosted ledger and proposal state checked first (the Supabase connector could not
  connect from this session). Migration 019 and `group-collection-discovery.sql` reference each other, so
  the fix is a new tracked migration that promotes the collection-enrollment, invoice-corrections and
  discovery proposals after 019, written idempotently against what is actually applied. Production is not
  affected while Group Collection stays preview-only.
- **CX16** changes which invoices enrol (a due-date window and late-candidate review); it must change
  discovery and preview together. **B5** is mitigated in the app, which always sends `as_of` in the rule's
  time zone; the database default still uses the workspace zone.
- **CX22** is a public-endpoint rate-limit design (client identity behind Vercel's proxy).

## Prior references for remaining work

Use the [frontend requirements](claude-execution-handoff.md) with the current work record.

| PR | Item | Status |
| --- | --- | --- |
| [#24](https://github.com/nasrinaiv0/vayad/pull/24) | Group Invoice Collection: React and native presentation against the scope, dry-run and client checkpoint contracts | Open |
| [#23](https://github.com/nasrinaiv0/vayad/pull/23) | Reconcile "Restore my edits" and other recovery cases into the single cloud-draft engine | Implemented and tested locally |

## Change log

- **8 Dec:** queue created. CX1 (Premium billing), CX2 (assistant privacy) and CX4 (design collection review)
  added. The later Codex slice restricted the model request to static help and kept activation gated.

## 19 December 2026 · MAIL1 · reconnect recovery

Codex on codex/atomic-mail-reconnect from 6814b31, before commit. [Mail safety](mail-reconnect-safety.md) records the failed PostgreSQL and identity tests, atomic repair, proof and remaining provider requirements. 387 API tests passed, strict mypy and Ruff passed. No change to scopes, deployments or live delivery. Independent review pending.

## Group workflow contract — 2026-12-09

Codex owns the durable workflow, overview and isolated discovery on PR #24.
See [version and activation contracts](group-invoice-collection.md#backend-contract).
The current runner admits eligible invoices and executes internal steps. Provider
dispatch and reply intake, refunds, disputes, owner SMS escalation, and hosted
monitoring remain open backend acceptance items. The isolated checkout transaction
exercises settlement cancellation without a live provider or hosted database.

## December 9 master remediation

Codex prepared the opt-in recurring scheduler, private collection heartbeat and
monitor, durable design recovery and advisor hardening on the PR #24 stack.
The runtime enable flags default off. Keep the deployment, database and external
provider approvals separate. The current source and production inventory,
checksums and outstanding tests are recorded in the [release checklist](master-release-checklist.md)
and [production runbook](production-runbook.md).

- **13 Dec:** PR audit (all PRs, release state, governance) added CX13–CX24; see [pr-audit-2026-12-13.md](pr-audit-2026-12-13.md).
- **13 Dec:** Claude fixed CX14, CX15, CX17–CX20 and CX23 (B6, B7, A6) and built email connections
  (CX25–CX27 added for review) on `claude/email-connections-production`.
- **14 Dec (logo):** owner supplied a new Vayad mark (white paper plane, gold shadow, dark tile;
  240×240 PNG, stored byte-exact as `public/logo/vayad-icon-240.png`). The web app now uses it everywhere.
  **For Codex:** the native/store pipeline still uses the old `Vayad-App-Icon-Kit.zip` through
  `tools/prepare-branding.py` (`/favicon.ico`, `apps/android/scripts/sync_web.py`, iOS AppIcon). Replace that
  kit once the owner provides a 1024×1024 master (240 px is too small for store icons); do not upscale.
- **14 Dec:** PR #25 merged to `main` (`c36deb8`, owner-authorized; operator script only). Email settings
  became a provider list with detail pages (`ae0bb1b`); the OAuth callback now returns to
  `/#settings/email-{provider}`. Owner direction: **no borders** anywhere in the UI (`c055b24`, rule in
  [frontend-quality.md](frontend-quality.md)); Codex's experience work follows it. The stack (#22 → #24 →
  #26 → #27) stays unmerged until CX13, CX25 and CX27 are done and CI is green.

## 14 Dec — CX13 continuation

The six CLI-generated migration blobs passed the isolated rehearsal on PR #28 source head e07aea1. See [development checkpoint](no-backup-development-2026-12-14.md). The tracked promotion requires fresh CI and independent review. Historical 019 is immutable. CX25 mailbox identity, CX22 public endpoint rate limiting, CX27 migration review and production recovery remain open. No production SQL, paid execution or promotion.

## 14 Dec — stack merge

Owner instruction: merge all PRs. Already in `main`: #22 (`ca807a5`), #24 (`a6643c9`) and #25 (`c36deb8`). #28
was merged into #27. #27 now targets `main` and carries #26 (including `2a3070a`) and #28, so merging it closes the
stack. Merge only on green exact-head CI. Reconciliation choices:

- **Draft persistence:** kept the `flush()` version in `apps/web/src/lib/draft.tsx`. It saves the pending draft on
  `pagehide`, on `visibilitychange` to hidden and on unmount. Codex's pagehide test passes against it.
- **Mascot check:** kept Codex's strict `--types @webgpu/types` line instead of `--skipLibCheck`.
- **Offline header:** #26 failed `settings-fullscreen` in CI because the offline notice pushed the pinned header
  down. The fix is the fixed-position `.offline` rule in `base.css` for full-screen views.

- **UI and design come from Codex (owner, 14 Dec).** The merged tree uses Codex's #26 stylesheets unchanged.
  Claude's earlier border removals (fields, picker, invoice paper, dark chips, follow-up, onboarding inputs) were
  reverted to Codex's values; Codex decides how the owner's earlier "no borders" direction applies in its design.
- **Composer width (owner, 14 Dec, kept):** the composer must match the dock width. `shell.css` keeps the shared
  `--bottom-width: min(100%, 460px)` for `.composer-wrap` and `.dock`; `production-readiness.spec.ts` enforces it at
  320, 390, 834 and 1440px. Preserve this in any restyle. Claude's other style
  additions: `.load-failed` (new load-error screen), the full-screen `.offline` position fix, and `mail.css` for the
  email screens, which #26 has no design for. Codex may restyle any of them.
- **Logo (owner, 14 Dec):** in the UI the paper plane stands alone, with no tile, circle or border. Use
  `components/ui/BrandMark.tsx` (header, account dialog, landing, intro) and the matching inline SVG in
  `index.html`. The front wing follows the text colour and the back wing stays gold `#d1b939`. Favicons and app
  icons (`/vayad-dispatch.svg`, `public/logo/*`) keep their dark tile because home screens need a filled square.
  `branding.spec.ts` checks for no tile and no background or border on the header mark.
- **Public page is one screen (owner, 14 Dec):** `#start` fits the viewport at every size with no scrolling at
  default text size. Codex's visuals are unchanged. The sample invoice sits in `.sample-slot`, a size container that
  scales it to the height left. The tools row shows only on wide, tall windows. "Open guest workspace" moved into the
  line under the hero buttons, and the footer holds only the legal links. `arrival-layout.spec.ts` checks 320×568,
  390×664, 430×764, 844×390, 834×1112, 1280×720 and 1440×900. Larger text may scroll rather than clip.
- **True neutral palette (owner, 14 Dec):** black is black and grey is grey, with no blue or warm tint. Dark mode:
  canvas `#000000`, surfaces `#111111` / `#1b1b1b` / `#262626`, text `#f5f5f5` / `#c4c4c4` / `#9e9e9e`. Light mode:
  canvas `#f4f4f4`, surfaces `#ffffff` / `#ebebeb` / `#dedede`, text `#0a0a0a` / `#3a3a3a` / `#616161`. Shadows and
  scrims use pure black. The landing page uses `#ffffff` / `#000000`. `theme-color`, the manifest and the boot screen
  match. The lemon accent and status colours are unchanged. Keep new colours untinted.
- **Compact, fluid landing controls (owner, 14 Dec):** "Sign in" is a 34–40px pill and the hero actions are 40–48px.
  Labels and sizes use `clamp()` against the viewport, with label floors of 13–14px. An invisible `::after` keeps
  every tap target at 44px or more.
- **Line-item import (owner, 14 Dec):** the editor has an "Import" button next to "Add line item"
  (`features/invoices/lineImport/`). It reads CSV/TSV and Excel `.xlsx` files (first sheet, no third-party
  library; inflated size capped at 24 MB, files at 2 MB). It also reads cells pasted from Google Sheets or Excel.
  Values stay exact decimal strings; total, subtotal and invalid rows are skipped with a reason. The review step maps
  columns before anything is added, and the service still calculates totals.
  **New for Codex (CX28): live spreadsheet connections.** The dialog lists Google Sheets and Microsoft Excel
  (OneDrive) as "Needs setup". To switch them on: server-side OAuth with Google (`spreadsheets.readonly` or Drive
  file picker) and Microsoft Graph (`Files.Read`), tokens in the existing AES-GCM vault, a read-only endpoint that
  returns rows as `string[][]` for the existing review step, per-workspace isolation and rate limits. The provider
  keys need owner approval.
- **Home header (owner, 14 Dec):** Home shows only the title and "New invoice". The workspace switch stays on the
  profile button. Sample figures carry a small "Sample" tag inside the Total collected card instead of a separate
  "Fictional sample data" row.

Still open after the merge: CX25, CX22, CX27, production backup and restore rehearsal, provider keys. No production
SQL or migration has been applied.

## 14 Dec — NasrinAI import analysis (Claude)

Owner request: let NasrinAI analyse imported spreadsheet data, create the invoice, and preview the import as a
table. Built on branch `claude/ecstatic-maxwell-bxz9xv` from `main` at `9002f74`.

- **Table view:** the review step lists every source row in sheet order. Ready rows show description, quantity,
  unit, unit price, discount and tax; skipped rows show their cells and the reason. Row numbers match the sheet.
  Column mapping sits under "Columns", open automatically when no price column is found.
- **NasrinAI analysis** (`lineImport/analyze.ts`, `ImportAnalysis.tsx`) runs only on the device: no sheet data
  leaves the browser. It finds:
  - the line-item table below any title rows;
  - the client ("Bill to", "Invoice for", "Client" …), invoice date, due date or terms, notes and currency;
  - duplicates, missing descriptions and zero prices.

  It never guesses an ambiguous date such as 03/04/2026. The sheet's own Total or Subtotal row is compared with the
  `/api/v1/draft/invoice-totals` result by exact decimal equality; the browser does no money arithmetic. The person
  edits every field, then "Create invoice" replaces the draft's details and items.
- **New for Codex (CX29): model-powered analysis.** The assistant backend deliberately sends only static help topics
  to the model (CX2). Sending customer spreadsheets to a model needs your design and owner approval:
  - data minimisation (for example, column titles plus a few redacted sample rows);
  - consent wording and zero-data-retention routing;
  - structured output validated against the same `DraftedInvoice` shape;
  - per-workspace quotas, and no automatic creation without review.

## 14 Dec — Templates: catalog retired, premium designs locked by plan (Claude)

Owner decisions:
- Remove the 30 catalog templates from the app.
- Show every premium design in Templates, unlocked only by a plan.
- Free accounts get the standard invoice only.
- Onboarding designs become a locked preview.

Frontend (this branch):
- **Templates page:** `features/templates/DesignGallery.tsx` replaces `TemplateLibrary.tsx`, which is deleted
  along with `templates.css`. It shows the free Standard invoice and all premium designs from
  `/api/v1/designs/collection`. Each premium design carries a lock and opens a preview with "Unlock with Premium",
  which goes to `#premium`.
- **Entitlement:** `lib/entitlement.ts` (`usePremiumDesigns`) reads `capabilities.premium_designs`. That field is
  absent today, so every account is locked; this matches `VerifiedPrincipal.premium=False`.
- **Applying designs:** `DesignedPaper` and the editor apply a profile or snapshot `presentation.design` only when
  entitled. Otherwise the standard paper is used.
- **Onboarding:** the design step is a preview with a Premium chip. A chosen design is kept as a favourite.
- **Follow-up scheduling** (`InvoiceSchedule`) now shows on every draft. It was only on catalog drafts before.
- **Legacy drafts:** drafts that already reference a catalog template (`catalog_template`) still render.

**New for Codex (CX30), needed before plans go on sale:**
1. Report `premium_designs: boolean` in `/api/v1/capabilities` from the verified plan.
2. Enforce it server-side: reject or strip `presentation.design` in draft saves, snapshots and PDF rendering for
   accounts without it. The client gate is presentation only.
3. Retire the catalog API (`/api/v1/templates*`, `designs.json`, manifest policy) with a compatible path for
   drafts that hold `catalog_template`, including migration and PDF fallback.
4. Billing and entitlement (CX1) decide who is premium.

## 14 Dec — Owner override: Claude covers Codex's lane for CX30 (temporary)

Owner instruction: "override codex responsibility for now only". For this PR, Claude implemented the CX30 server parts
normally owned by Codex. This is a temporary reassignment, not a change to the charter. Codex should review these
changes independently.

- `GET /api/v1/capabilities` reports `premium_designs` from the caller's verified principal (`VerifiedPrincipal.premium`).
  Anonymous callers and accounts without a plan get `false`. `auth.verify` still sets `premium=False` for everyone until
  billing (CX1) exists.
- `POST /api/v1/personal/drafts/{id}` refuses `presentation.design` with 403 ("Active premium subscription required for
  the selected design") unless the principal is premium. This check runs before storage. PDF export already refused it.
- The editor drops a locked design from snapshots before save and export, so earlier drafts are not rejected.
- OpenAPI contract and TS types are regenerated. Tests are in `services/api/tests/test_personal_drafts.py`.

Still open for Codex:
- Send the bearer token on the capabilities request once plans exist. The browser fetch is anonymous today, which is
  correct while no account is premium.
- Retire the catalog API with a compatible path for drafts that hold `catalog_template`.
- Billing.
- Independent review of this server change.

## 15 Dec — Liquid glass across Vayad, no rim (Claude)

Owner direction: apply the liquid-glass lens (radius 30, refraction 100, dispersion 63, highlight 100, blur 0) across
Vayad with no rim, and choose the placement carefully. The lens is rendered locally in
`components/ui/LiquidGlass.tsx`; the third-party `liquid-glass.js` is not loaded, and the production CSP blocks it.

**How it renders:** the edge map comes from the shape's signed distance field. It is neutral in the middle and pulls
content inward across the curved bezel, like a real lens. Red, green and blue bend by slightly different amounts
(dispersion). The map is a `blob:` URL, which the CSP allows, and is cached by size. Only Chromium can refract a
backdrop; other engines get a light frost. Turning Liquid Glass off or asking to reduce transparency gives solid
surfaces.

**Placement:** a lens is only meaningful over moving content, so it goes where content actually passes behind.
- **Bottom bar:** pages now scroll beneath the floating composer and dock, and reserve the bar's live height
  (`--bottom-h`) so the last row always scrolls clear. A veil sits only behind the dock row.
  - Dock active pill (icon only): clear lens, blur 0.
  - Composer and + menu (they carry text): the same lens plus `blur(10px)` at 84% surface. Legibility comes before
    the pure clear lens.
- **Premium plan cards** over the silk backdrop: the lens replaces the old noise ripple, and the inset rim lines are
  removed.
- **Templates lock badges:** small lenses over the invoice artwork.
- **Not used:** toasts (their own row, nothing behind), headers and the pinned Settings row (must stay opaque),
  dialogs (behind a scrim) and cards.

**No rim anywhere:** the `--pill-rim` tokens and the inset rim shadows are removed. The highlight is a soft top sheen.

**Tests:** `liquid-glass.spec.ts` covers content scrolling under the bar, the last row scrolling clear, rimless
lenses, and the solid bar when glass is off or transparency is reduced. `layout-regression.spec.ts` now measures the
reserved content area.

### 15 Dec — Liquid glass refraction setting (Claude)
- Owner: refraction at 100% by default, adjustable in Settings → Liquid Glass (0–100%, step 5). Stored in `vayad.preferences.refraction`, clamped on read.
- `useLiquidGlass` scales displacement as `refraction/100 × bezel`; at 0% no filter is emitted and surfaces fall back to frost only. Slider is disabled when Liquid Glass is off.
- Presentation-only preference; no server contract change. Tests: `liquid-glass.spec.ts` (default 100, 50% halves scale, 0% removes filters, slider persists).

### 15 Dec — NasrinAI import review fixes (Claude)
- Privacy copy now truthful: the sheet stays on the device; only the chosen line items go to the Vayad totals endpoint.
- Summary rows: `TOTAL_ROW` covers "Total Amount Due", "Total due", "Grand total (incl. VAT)", "Amount payable", "Net total", "Balance", "Total USD". Sheet total is taken only from total rows (not VAT/tax/balance) and an empty cell never clears it.
- Currency prefixes matched whole: US$→USD, CA$/C$→CAD, AU$/A$→AUD, S$/SG$→SGD.
- "Create invoice" from a sheet starts a separate draft: drops cloud id, pending save, origin, the snapshot customer, draft number and reference (earlier cloud draft stays as saved). Seller, payment instructions and presentation are kept.
- No API/financial contract change. Tests: `line-import.spec.ts` (14, incl. regression for each finding).

### 15 Dec — Progressive frost under the bottom bar (Claude)
- Owner reference recording: frosted, blurred bar with no line. The frost now covers the whole bar (composer and dock), fading in 40px above the composer: `::before` blur 16px + veil, `::after` blur 36px from 30% down (raised from 8/22px, owner: blurrier), both with feathered masks. Composer fill 76% surface, blur 18px (was 10px), over the frost. Reduced transparency still turns all of it off.
- Test: `layout-regression.spec.ts` pins both layers, feathered masks and that the frost starts above the composer.

### 15 Dec — Dock press-and-slide; whole-nav glass reverted (Claude)
- Owner preferred the pill-only glass: `4d9895d` (whole-nav glass bar) reverted in `6c4cda1`.
- New: press and hold (160ms) or drag (>6px) on the dock and the active pill grows (scale 1.22×1.28), follows the pointer and previews the tab beneath; release selects it. Taps and keyboard unchanged; RTL-aware; clamped at the ends. Position is written to `--drag-x` directly (no per-frame React render), transform-only motion. `shell/useDockScrub.ts`; dock uses `touch-action: none` so touch slides aren't cancelled.
- Test: `dock-scrub.spec.ts` (hold grows the pill, it tracks the pointer, release selects; tap still works; clamps past the end).

### 15 Dec — PR #33 frontend review fixes (Claude, owner-directed, on codex/vayad-fox-and-accounts)
- `684868c`: onboarding slack under 600px height (CI 320x568 overflow) and dock tap feedback restored (not while sliding).
- DeviceGate: decide the device slot only when capabilities are known. Before, a failed capabilities load counted as Free (paid second account saw "Free allows one account"), and a failed background refresh unmounted the open workspace (Boot, then possibly the limit screen). Now: a startup failure says the plan couldn't be checked (Try again); a refresh keeps the identity's last decision until the plan is known again; a real downgrade still re-decides. Test: `plans-and-device.spec.ts` (fails on the previous gate). Server enforcement unchanged.
- MET Norway: browser requests are simple GETs (no custom headers), so the Origin header identifies the site, which their FAQ accepts. Open for Codex/owner: (1) a person must accept MET's Terms of Service; (2) in the Capacitor apps the Origin is localhost, not vayad.nasrinai.com, so native weather requests may not identify the app; (3) confirm attribution of MET data (CC BY 4.0) is sufficient via the Settings note.

### Settings integration · 16 December 2026

Codex reconciled PR #32 with #33, including weather, account limits, draft clearing and explicit subscription checks. Preserve legacy link targets, privacy access and disabled sending. Review the PR check results before source merge. Native visual acceptance and production promotion remain separate.

## 19 December · DB1–DB3 checkpoint

Before commit on codex/reconcile-release-safety. Codex extended the SQL preflight and checksum coverage, added quota row identity, corrected the pending Settings proposal and exercised active, revoked, Free and expired access after it. PostgreSQL 17.12 synthetic clean and 019 restore passed, as did the legacy 009 path using the local socket option. 12 unittest cases and immutable SQL checks passed. See [database evidence](database-reconciliation.md) and [open work](feature-completion-matrix.md). No hosted SQL changes, activation, UI change or independent review. Next verify missed-date review, auth recovery and release controls.

## 19 December · worker checkpoint

Before commit and draft PR, Codex on a6f45884f970ff120ab29805c0daa5da4c57d752. DB4 restricts worker roles, JOB1 routes missed discoveries to existing review holds. Full chain inventory now 36. [Isolated tests](production-release-evidence.md) passed for worker and DB scope. No UI change. Confirm overview holds on devices, independent review, production-volume plans, dedicated monitor, backup rehearsal and approval before any activation. No deployment.

## 19 December · PRIV1 checkpoint before commit

Codex on #35 ccce670. Protect the existing personal download in Settings after subscription enforcement. No UI or payload changes. The original error, scoped privilege change, tests and rollout restrictions are in [database reconciliation](database-reconciliation.md). PostgreSQL 17.12 synthetic 009, 019 and clean checks passed. Require independent review of owner filters and PostgREST cache acceptance before any execution. No activation.

## 20 December 2026 — preserve personal access and today’s invoices

Settings must preserve bounded authenticated personal export regardless of plan or optional paging. Never expose account downloads in local mode. Verify effective grants, release contracts, representative lock and scan costs, quota table rewrite and recovery with an approved backup before a hosted upgrade.

## 17 December 2026 — PR #34 access, delivery and archive checks

Codex owns the final CI and merge for PR #34, integrating Settings from #32. The related paths are services/api/auth.py, automation.py, collection_decisions.py, collection_worker.py, engine.py, apps/web/src/features/automation and invoices, Apple Core, TemplatesView and InvoicesView. The active group tests in supabase/tests now exercise the restricted runner after the migration installing the plan guard. No migration was edited. Verify an approved backup, real restored rehearsal, account and device builds before any hosted rollout. Independent implementation review remains separate from owner, legal and platform approval.

## 17 December 2026 — Welcome and local draft integration

Codex owns the landing, device, invoice editor and shared shell changes on codex/local-invoice-entry. This first checkpoint predates PRs #32 and #34. Reconcile Settings, account-only calculation and file endpoints, deletion, offline use, motion, accessibility and native coverage before release. Confirm that no private account is requested or exposed by a local draft.

## 17 December 2026 — Reversals and recipient verification

The approved selection must match the latest lookup for its workspace, revision and sandbox. Changes are in GroupCollection, WorkspaceControls and engine.py. Recheck exact-head CI on PR #34. Preserve verified identity, worker grants, device testing and separate rollout approvals.

## 20 December 2026 — restrict Play test verification

Source-only Play sandbox code has no purchase endpoint, UI, access grant or real credentials. Keep it isolated. Confirm Publisher registration, test accounts and billing lifecycle separately before any provider trial.

## 20 December 2026 — mailbox readback rollback

Preserve atomic mail replacement including the final read. Require stable sender binding, verified Microsoft identity, revocation and provider validation before any activation. The synthetic rollback test is source evidence only.

## 20 December 2026 — reject mixed account and mailbox callbacks

Mail and sign-in callbacks now share the same field names and code constraints. A mailbox return must be in the main query by itself. The auth boot parser runs first and clears ambiguous credentials. Integration with local entry must preserve the verified deletion route and show sign-in recovery even for a callback without an initial hash.

## 20 December 2026 — code entry feedback

The follow-up sign-in check covers retry before entering the code, after successful sign-in and on logout. Complete real provider and native return-path checks in the approved staging environment.

## 17 December 2026 — Local-only estimate and storage checks

Codex owns local-entry work in apps/web/src/lib, Settings and InvoiceEditor, tested by local-entry.spec.ts and test_local_estimate.py. Verify the new policy, access and deletion pages, native entry and account gating before a release. Online totals remain authoritative and must never fall back to the display-only estimate.

## 20 December 2026 — privacy and deletion entry

Web and API use contracts/policies/documents.json. Direct /delete-account starts at /#settings/delete, uses the verified identity and intake availability, and neither creates accounts nor performs deletion. Recheck PKCE and blocked device slots on integration. Confirm operator address, retention, backup expiry, staffed privacy request handling, App Store and Play submissions and region-specific legal approval separately. No live publication or provider operations.

## 20 December 2026 — integrated recovery and local entry

The account callback parser precedes mailbox capture at module initialization. Only a single exact deletion intent can switch the redirect to account verification. No callback submits a request. Verify all paths on the integrated candidate.

## 20 December 2026 — integrate the verified account, export and readiness checks

Keep first-run sender setup optional. Verified Free accounts retain the personal records download in Data & storage and Privacy & security. These checks run on synthetic records. The hosted database and signed distribution still require separate verification and approval.

## 20 December 2026 — compact Settings and business details

Settings search and old routes retain nested destinations. Use #settings/plan for plan details and #settings/methods for payment providers. Public policy text is under review. No changes to issuance, subscription entitlements or live sends. Additional visual and privacy validation continues before acceptance.

## 20 December 2026 — automatic decorative motion

Owner requested continuous illustration playback with no header control. Keep the two reduced motion paths and the real pause action on recurring invoices. TypeScript and 107 targeted browser cases across motion, Settings, sign-in and workspace navigation passed locally.

## 20 December 2026 — readable Settings, storage and provider states

Provider availability is distinct from an application in progress. The previous GitHub mailbox assertion expected a pending badge even with no enrollment. It now checks both unavailable providers. The new Settings layout keeps the legal links in the default 390 by 844 phone viewport.

## 20 December 2026 — Respect device clearing and privacy choices

TypeScript passed. Browser regressions reproduced the stale writes, revocation and email recovery failures before the changes. The targeted pass had 27 successes and a signed-in test teardown race. Wait for capabilities on return. Both affected paths passed twice. These checks use mock accounts, forecasts and privacy intake. No hosted service configuration changed.

## 20 December 2026 — Vayad notices and Help Center

After detecting and correcting a shared Help import failure and stale locale test, the focused Chromium pass completed with 120 passing cases including both color schemes, local entry, no-script pages, sign-in draft preservation, Back behavior, keyboard navigation, and automated accessibility checks. npm run build and six API settings tests passed. These checks do not establish counsel review, hosted deletion, app-store approval, live mail or tax eligibility.

## 20 December 2026 — Local storage recovery and motion checks

The local production build, six policy service checks and 51 Chromium entry, device and motion checks passed. The prior WebKit sample passed 30 tests before the latest refinements. Recheck the new head in CI and independent review. Approval of NasrinAI’s public contacts does not approve retention, markets, publication or live delivery.

## 20 December 2026 — Browser clearing and current exports

Both defects reproduced on 1575fee. All 67 focused Chromium checks now pass, including real multi-tab clearing, storage denial, export isolation, MFA, Settings and policy navigation. The production build, six API Settings tests and 22 repository tests pass. Captured 23 phone, tablet and desktop views with no horizontal overflow or page errors. The offline review package includes 54 sections and 102 checked links. CI, independent re-review and native checks follow. Live rollout remains a separate decision.

## 20 December 2026 — Bind sandbox commands to the reviewed approval

The original race, over-limit preview and keyboard failures were reproduced. After changes, 470 API tests, 17 focused browser cases, TypeScript, Ruff and mypy passed. Chromium also passed 48 UI checks after the focus fix. The local PostgreSQL 17.12 rehearsal covered a fresh installation and synthetic 019 dump restore, including both new migration proposals, the stale-approval rollback, successful replay, concurrent workers and access checks. The 39 recorded SQL file hashes match. Review and full hosted CI remain required. No hosted data, release flags, messages or deployments changed.

## 20 December 2026 — Revoked access, recipient review and legacy names

Reproduced a denied pause leaving a private balance visible, combined recipient scopes, unreadable historical rows and two blank-name writes. All 15 Chromium group cases, 472 API tests, TypeScript, strict mypy and the service plus group verifier Ruff checks now pass. A broader optional Ruff run identified 19 existing warnings outside this change. The earlier PostgreSQL 17 clean and synthetic upgrade runs cover unchanged SQL. Source-only review and CI remain separate from any deployment, hosted migrations or live sending.

## 20 December 2026 — Integrate collection history into Settings

Combined revision passed production build, 474 API tests, 22 repository tests, 63 integration browser checks, strict mypy, service lint, 39 migration hashes, and isolated PostgreSQL 17 fresh and 019 upgrade paths including draft-release-check.sh. Before integration f502c73 passed 36 WebKit checks, all three remote workflows and the second independent assessment. Check the merged head independently and in Actions before source merge. No production authorization or execution.

## 21 December 2026 — Mobile draft access, privacy and release checks

A signed-in browser started a draft backup after its cookies were cleared. The regression now blocks it. On fba39d37 plus this change, 61 focused Chromium cases, 474 API tests, 25 repository checks, production build, contract regeneration, strict Python checks, 39 migration hashes, Capacitor sync, isolated Java routes, Swift parsing and seven Linux Foundation/XCTest checks passed. Full mobile compilation, screenshots, independent review and current Actions results are separate gates. Public PR jobs use standard hosted runners only. Signing, Codemagic account changes, store submissions, hosted data and production remain untouched.

## 21 December 2026 — Verify the approved schedule on the restored database

Codex reproduced the missing approval reader with PostgreSQL 17 and a local-only Unix socket. The corrected full 009 restore, clean install and synthetic 019 upgrade passed, including the stale-command rollback, review holds, approval projection and 40-file manifest. The new migration is 20261220191500_collection_approval_snapshot.sql, SHA-256 eae85ae024bade6c03391aadd1e9de2b20b9fc50d1c6953008496919584ec6a8. It adds a restricted reader with a three-second lock bound and no data backfill. Keep the prior app until schema and roles are verified, use forward repair, and require an authorized backup and recovery drill before any hosted migration. Independent review, combined browser checks and CI remain open.

## 21 December 2026 — Confirm the full effect of Resume

The independent review session review42 held the prior revision for an incomplete Resume explanation. Before the fix, the scope copy, duplicate-name and refresh tests failed. Codex verified 66 Chromium cases, 476 API tests, 22 repository checks, strict build, type, lint and schema checks. Clean PostgreSQL plus 009 and 019 restores passed. The transactional fixture pauses a v2 assignment under v3, resumes it and verifies v2 rule binding. Captured both themes at 320, 390, 820 and 1280 pixels. Re-review and CI are separate. Preserve sandbox-only restrictions. No hosted, sending or billing actions.

## 21 December 2026 — Historical and paused schedules

Codex reproduced both stale messages in Chromium before changing ApprovalReview. The production web build, all 23 workflow cases and four additional responsive render checks passed on the corrected code. Ask for an independent final check against this revision and green CI before source merge. No release action.

## 21 December 2026 — Require a verified account for every invoice editor

Codex verified the combined production build, generated contract, strict types, service lint, 476 API tests, 32 repository tests, 68 Chromium cases, Java routes, Capacitor sync, Swift parsing and all 40 migration digests. Isolated PostgreSQL 17 passed clean and restored 009/019 upgrades. Reviewed earlier iPhone, iPad and Android welcome captures on 4b1eeac. The later account-only revision requires its own renders and independent review. Never treat these test builds as signed or authorized for release. Deployment, hosted migrations, store publishing, sending, payments and policy approvals remain separate.

## 21 December 2026 — Account recovery and native Apple authorization

The owner requires sign-in to create and edit every invoice. Keep the read-only public catalog and the account deletion path. The reviewed inputs were main e333bc4, #43 6ebacf2 and #44 6ff6f90. A clean synthetic tree da2cb3d54a3f9c96ec1b26e30b5138a695152d69 passed 478 API tests, 40 repository tests, static checks, all 40 migration hashes and 2,307 reminder comparisons. Disposable PostgreSQL rehearsals covered fresh, restored 019 and populated 009 schemas. These results describe the starting point only.

For this revision, inspect exact-head CI and repeat integration without merging. The identity administrator still owns live provider configuration, real Apple consent, cancellation, relay, revocation while locked and email/MFA acceptance. Public production account discovery and reader URLs returned 404 at inspection. No production writes, signing, sending, publication or release approval. Continue with financial response validation, hosted drift evidence and rendered device acceptance.

## 22 December 2026 — Draft precision, input safety and recovery

Codex prepared the pending calculations and currency changes on #43 over 4ae85e7, including regression tests for pasted numbers and the assistant subtotal. Recheck sharing authority and native localized input before release. Preserve #44 at 6710c1a for the independent Apple preview. Keep verified sign-in mandatory. The 165 available currency scales govern provisional calculations only. Keep all live operations off. Continue via the [current handover](next-agent.md), starting with the exact heads, overlapping proof/dispute holds, unrelated payment proof acceptance, refund identity and out-of-order event tests. The independent accounting review identified those remaining risks in the in-memory simulator. Do not infer live payment or delivery readiness from these checks.

## 22 December 2026 — Resume from the draft PRs

Codex · [Start here](continue.md) then read the [P0–P3 work and next tests](next-agent.md). Use the current #43 and #44 head SHAs from GitHub. Implementation references are 2ac2011 and 6710c1a. Keep verified sign-in, server financial authority, the patched Android dependency and one reminder preview. Check export permissions at action time, then reproduce the unresolved payment cases with synthetic fixtures. The December 21 verification record is historical. Keep both PRs in draft until separately authorized. No production, signing, paid or store activity.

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

### 28 December 2026 · Follow-up and payment safety

Codex worked from 7faf1e19. See the [automation record](autopilot-progress.md#delivery-and-payment-checks-from-7faf1e19)
for paths, changed behavior, synthetic tests and outstanding live gates.
Verify the remaining payment race and Gmail and Outlook acceptance,
bounce and revocation with approved test accounts before activation.

### 28 December 2026 · Sandbox balance page

Codex extended the follow-up checkpoint 30ed3bbc. The [balance view](autopilot-progress.md#sandbox-balance-page-28-december-2026)
uses the existing sandbox contract. Check hosted CI, link routing,
revocation and the payment ledger in an authorized staging rehearsal.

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
