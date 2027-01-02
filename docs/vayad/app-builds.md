# iPhone and Android app builds

Follow the [Apple submission checks](apple-review.md) before review. Uploading a binary does not update the localized product descriptions or the Privacy Policy URL.

Owner request, 25 December 2026. Both builds run in GitHub Actions.

| Workflow | What it does | When it runs |
| --- | --- | --- |
| **iPhone app to TestFlight** | Builds the iPhone and iPad app, signs it and uploads it to TestFlight | A merge to `main` that changes the Apple app, or **Run workflow** |
| **Android app (AAB)** | Builds and signs the AAB and keeps it as a download for 30 days | A merge to `main` that changes the web or Android app, or **Run workflow** |

TestFlight distribution and store publication are separate. The owner controls App Review and Google Play release.

A missing App Store Connect key now fails the TestFlight workflow, including after a merge. A push can still skip Android signing with a notice if its keys are missing. **Run workflow** names the missing keys on both platforms.

## Combined release after PR #73

The owner requested a TestFlight upload when the combined work lands. The approval to merge is separate because it also deploys the API and web app and starts the Android release build.

1. Before landing [#73](https://github.com/nasrinaiv0/vayad/pull/73), check the [current handoff](../../HANDOFF.md) and satisfy the production rollout gates. The **macs** job in Mobile verification checks each current source head from #65 through #72 against the exact candidate. Recheck if a source branch advances. Review every source and resolve open questions before landing the combination.
2. After merge approval, use **Create a merge commit** once on #73. Keeping the original heads reachable lets GitHub recognize [indirect merges](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/incorporating-changes-from-a-pull-request/about-pull-request-merges#indirect-merges). Squashing or rebasing replaces those commits. Merging individual source branches first can start earlier deployments under the current main workflow.
3. Confirm the resulting main revision and all nine PR states. The single push changes the Apple app and its workflow. [iPhone app to TestFlight](https://github.com/nasrinaiv0/vayad/actions/workflows/iphone-testflight.yml) checks the app ID and team, validates the exported IPA and uploads that same file once. Keep the run link, main SHA, version, build and SHA-256 from the summary.
4. The **processing** job runs separately on Linux and reads [Apple’s build status](https://developer.apple.com/documentation/appstoreconnectapi/get-v1-builds). It checks the exact app, bundle ID, iOS release, version and build number. Only an unexpired `VALID` build passes. If the status is delayed, check TestFlight and retry only **processing**. A timeout leaves acceptance unconfirmed. An invalid build needs investigation. If upload itself lost its connection, look for the exact build in App Store Connect before requesting a new delivery.
5. Verify the tester group, export compliance and actual installation. Apple processing alone cannot establish tester distribution or subscription readiness. Do not submit to App Review on the strength of this workflow.

## Set up once

### 1. Make a safe place for the keys in GitHub

The repository is public. This setting keeps the keys away from every branch except `main`.

1. Open the repository's **Settings**, then **Environments**, then **New environment**. Name it `app-stores`. If it is already in the list, open it: GitHub adds it when a workflow first asks for it.
2. Under **Deployment branches and tags**, choose **Selected branches and tags** and add `main`.
3. Add the keys from the next steps under **Environment secrets** on that same page.

### 2. iPhone

1. In App Store Connect, open **Apps** and add a new app if Vayad isn't there. Platform iOS, bundle ID `com.nasrinai.vayad`.
2. Open **Users and Access**, then **Integrations**, then **App Store Connect API**, then **Team Keys**. Make a key with **Admin** access. A key's access can't be changed later. With less access the build stops with `Cloud signing permission error`.
3. Download the `.p8` file. Apple offers it only once.
4. Add these to the `app-stores` environment:

| Secret | Value |
| --- | --- |
| `APP_STORE_CONNECT_ISSUER_ID` | The Issuer ID above the list of keys |
| `APP_STORE_CONNECT_KEY_ID` | The Key ID next to the new key |
| `APP_STORE_CONNECT_PRIVATE_KEY` | Everything inside the `.p8` file, with the BEGIN and END lines |

5. In the app's **TestFlight** tab, add an internal testing group with automatic distribution and add yourself.

No certificate or profile is needed at first. Apple makes and keeps the store certificate. An Admin key can change most of the account, so keep the file private and revoke the key in App Store Connect if it may have leaked.

#### If Apple doesn't share its certificate

Some builds stop with `Cloud signing permission error`. First check that the saved Key ID is the one in the **Admin** row. The `.p8` file has that ID in its name.

Apple can still refuse an Admin key. First look for an existing, valid Apple Distribution or iOS Distribution certificate whose private key the owner controls. Use that unencrypted RSA key in PEM format in `APPLE_CERTIFICATE_KEY`. Both `BEGIN PRIVATE KEY` and `BEGIN RSA PRIVATE KEY` are supported. The API key, a public certificate and a password-protected .p12 cannot replace this private key. Never send keys in a chat, issue or pull request.

If there is no existing key and the owner has approved requesting a new certificate, a new RSA key can be generated on the owner's computer with a private file mode.

```sh
umask 077
openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out ~/vayad-apple.pem
```

Add the whole file to the `app-stores` environment as `APPLE_CERTIFICATE_KEY`, and keep a private copy. The next build does the rest:

- It asks Apple for one **Apple Distribution** certificate and reuses it for every later build. A new key can request a new certificate even when the old one is valid.
- If the team has no place left for that kind, it asks for an **iOS Distribution** certificate instead. Apple lists the two as separate kinds, and both can sign an iPhone app for the store.
- It makes a fresh store profile for each part of the app, named `Vayad GitHub com.nasrinai.vayad…`, and replaces only those.
- It never revokes a certificate. Apple can reject builds that wait for review once theirs is revoked.

Apple allows a team only a few certificates of each kind. If both are full, the first job stops with `The Apple team has no place for Vayad's certificate` and says how many there are and when they end. It costs no Mac. Check existing keys or ask Apple to review cloud signing access. Never revoke a certificate as part of a retry. Other apps and pending reviews can depend on it.

### 3. Android

1. Run this once, in a terminal on a Mac or Linux computer, or in the iSH app on an iPhone. It makes the upload key and a password. In iSH, run `apk add bash openssl curl` first.

   ```sh
   curl -fsSLO https://raw.githubusercontent.com/nasrinaiv0/vayad/main/apps/android/scripts/make-upload-key.sh
   bash make-upload-key.sh ~/vayad-key
   ```

2. Add the content of the two files it names to the `app-stores` environment: `ANDROID_UPLOAD_KEY` and `ANDROID_UPLOAD_KEY_PASSWORD`. In iSH, `cat FILE > /dev/clipboard` copies a file.
3. Keep a private copy of the folder. If the key is lost, the account owner can ask for a new one in Play Console.
4. In Play Console, create the app and keep Play App Signing on. Google then keeps the key that customers' phones trust.

## Use it

- **iPhone.** Check all three jobs after the merge. Match the version and build in the summary against TestFlight and install it as a tester.
- **Android.** Open the finished run under **Actions**, download `Vayad-android-….aab`, and add it to a release in Play Console. The repository is public, so anyone signed in to GitHub can download it too. It holds no secret.
- **A new build by hand.** Open **Actions**, choose the workflow, then **Run workflow** on `main`.

Build numbers are 100 plus the number of the run, so each one is higher than the last. The iPhone number also ends with the number of the try, such as `104.2`. Don't rename the workflow files: that starts the count again, and the stores refuse a number they have seen.

## How it is protected

- The keys are used only in the steps that need them. Both workflows run only on `main`, never for a pull request.
- The Android app is built in one job and signed in another, so downloaded packages never run next to the upload key.
- Before the upload, the finished iPhone app is opened and checked: the right app, the live service, the public sign-in key, and permission for Sign in with Apple and everything else it asks for.
- GitHub is short of Macs. If it has none, **Mac retry** asks again for the newest TestFlight build. It never repeats a build that reached a Mac.
- Pull requests that change the Apple app build the same release archive without a key, so a mistake shows before the merge.

Without `APPLE_CERTIFICATE_KEY`, the same first job says whether the saved App Store Connect key has Admin access and how many certificates the team has. Apple can refuse an Admin key too. Some developers report that only Apple could change that.

## TestFlight audit on 27 December 2026

**The current blocker is Apple signing.** Main `c908385` [built the archive](https://github.com/nasrinaiv0/vayad/actions/runs/51985727306/job/160739145844) for 106.2. Apple refused cloud signing and Xcode found no store profiles for the app and widget. That run used an Admin API key and reported no distribution key in the job. The earlier [certificate request](https://github.com/nasrinaiv0/vayad/actions/runs/51732073627) hit the team's certificate limit. Check current settings in the private GitHub environment. The run history cannot verify what has been changed since.

1. Confirm that `com.nasrinai.vayad` has Sign in with Apple and App Groups. Confirm that `com.nasrinai.vayad.widgets` has App Groups. Associate both with `group.com.nasrinai.vayad`. Restore the matching certificate key or confirm Apple has restored cloud signing access. The signing job first checks both registered IDs when a private key is supplied.
2. Inspect the current PR checks and head, including the iOS device archive and both simulator jobs. Review the current provisioning and [SDK requirements](https://developer.apple.com/support/upcoming-requirements/). Check the signed-in app on devices for Apple login, invoice creation, cancellation, export, account deletion, logout, offline behavior and the widget after relaunch. Use synthetic data and authorized accounts. Keep store listing images and the reviewer's access under separate review.
3. Obtain the owner's approval for the actual production deployment and TestFlight signing and upload. This release tooling needs no database change and does not start Android signing by itself. If combined with other changes, recheck all migrations and workflow triggers first. Run only the approved main revision in the protected workflow.
4. The scripts check the archive, then compare the exported app and its widget with the expected build, their identifiers, shared capabilities and privacy manifest. The signed payload also needs a valid code seal, a current store profile for each target, the expected team, API origin and publishable sign-in key. The app identifier prefix is read separately from the profile. The keychain and API key files are temporary.
5. The job exports **one** IPA. It logs the SHA-256, checks it before each [App Store Connect command](https://developer.apple.com/help/app-store-connect/manage-builds/upload-builds/), validates the package and sends the same file only after success. Check Apple's response and confirm the build status in TestFlight. If transport disconnects, look for the build in App Store Connect before deciding whether to resubmit. Keep the workflow link, commit, version, build number, digest and processing result. Leave signing material and private logs out of the public repo.

For offline checks, run `python3 -m unittest tests.test_app_release tests.test_apple_signing tests.test_flight_package tests.test_flight_upload tests.test_testflight tests.test_mac_checks` from the repository root. They use disposable keys, local fixtures and simulated Apple commands. The Mac PR job also builds a real device archive, rehearses signing with a temporary key and checks the installed delivery commands. Neither path contacts the owner's Apple account. A failed check before transport prevents delivery. The separate processing check runs after delivery.

On failure, leave the previous TestFlight build available and correct the release branch. A revert on main also deploys and may trigger a new upload. Get approval for that action. No build here is an App Review submission.

## State on 26 December 2026

- **Android.** `Vayad-android-106.aab` is the signed bundle of the release of 26 December. No bundle has been uploaded to Google Play or installed yet.
- **iPhone.** App Store Connect accepts the owner's key and the app builds, but no build has been signed for the store or uploaded yet. Apple refused to share its certificate twice, the second time after `APPLE_CERTIFICATE_KEY` was removed. In between it refused to make a new **Apple Distribution** certificate because the team already has one. The next build with `APPLE_CERTIFICATE_KEY` also tries the other kind. That has not been tried with Apple.
- Signing with Vayad's own certificate was only practised on a Mac with a made-up one.
