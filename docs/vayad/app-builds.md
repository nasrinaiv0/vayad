# iPhone and Android app builds

Owner request, 25 December 2026. Both builds run in GitHub Actions.

| Workflow | What it does | When it runs |
| --- | --- | --- |
| **iPhone app to TestFlight** | Builds the iPhone and iPad app, signs it and uploads it to TestFlight | A merge to `main` that changes the Apple app, or **Run workflow** |
| **Android app (AAB)** | Builds and signs the AAB and keeps it as a download for 30 days | A merge to `main` that changes the web or Android app, or **Run workflow** |

Neither one publishes anything. Sending a build to App Review or releasing it on Google Play stays a separate step by the owner.

Until the keys below exist, a merge builds nothing and leaves a notice. **Run workflow** then fails and names the missing keys.

## Set up once

### 1. Make a safe place for the keys in GitHub

The repository is public. This setting keeps the keys away from every branch except `main`.

1. Open the repository's **Settings**, then **Environments**, then **New environment**. Name it `app-stores`. If it is already in the list, open it: GitHub adds it when a workflow first asks for it.
2. Under **Deployment branches and tags**, choose **Selected branches and tags** and add `main`.
3. Add the keys from the next steps under **Environment secrets** on that same page.

### 2. iPhone

1. In App Store Connect, open **Apps** and add a new app if Vayad isn't there. Platform iOS, bundle ID `com.nasrinai.vayad`.
2. Open **Users and Access**, then **Integrations**, then **App Store Connect API**, then **Team Keys**. Make a key with **Admin** access. Developers report that Apple's own signing refuses keys with less access.
3. Download the `.p8` file. Apple offers it only once.
4. Add these to the `app-stores` environment:

| Secret | Value |
| --- | --- |
| `APP_STORE_CONNECT_ISSUER_ID` | The Issuer ID above the list of keys |
| `APP_STORE_CONNECT_KEY_ID` | The Key ID next to the new key |
| `APP_STORE_CONNECT_PRIVATE_KEY` | Everything inside the `.p8` file, with the BEGIN and END lines |

5. In the app's **TestFlight** tab, add an internal testing group with automatic distribution and add yourself.

No certificate or profile is needed. Apple makes and keeps the store certificate. An Admin key can change most of the account, so keep the file private and revoke the key in App Store Connect if it may have leaked.

### 3. Android

1. On a Mac or Linux computer, run this once in the repository's folder. It makes the upload key and a password.

   ```sh
   bash apps/android/scripts/make-upload-key.sh
   ```

2. Add the content of the two files it names to the `app-stores` environment: `ANDROID_UPLOAD_KEY` and `ANDROID_UPLOAD_KEY_PASSWORD`.
3. Keep a private copy of the folder. If the key is lost, the account owner can ask for a new one in Play Console.
4. In Play Console, create the app and keep Play App Signing on. Google then keeps the key that customers' phones trust.

## Use it

- **iPhone.** Nothing to do after a merge. Apple usually needs a few minutes before the build shows in TestFlight.
- **Android.** Open the finished run under **Actions**, download `Vayad-android-….aab`, and add it to a release in Play Console. The repository is public, so anyone signed in to GitHub can download it too. It holds no secret.
- **A new build by hand.** Open **Actions**, choose the workflow, then **Run workflow** on `main`.

Build numbers are 100 plus the number of the run, so each one is higher than the last. The iPhone number also ends with the number of the try, such as `104.2`. Don't rename the workflow files: that starts the count again, and the stores refuse a number they have seen.

## How it is protected

- The keys are used only in the steps that need them. Both workflows run only on `main`, never for a pull request.
- The Android app is built in one job and signed in another, so downloaded packages never run next to the upload key.
- Before the upload, the finished iPhone app is opened and checked: the right app, the live service, the public sign-in key, and permission for Sign in with Apple and everything else it asks for.
- GitHub is short of Macs. If it has none, **Mac retry** asks again for the newest TestFlight build. It never repeats a build that reached a Mac.
- Pull requests that change the Apple app build the same release archive without a key, so a mistake shows before the merge.

## Not tried yet

The signing and upload steps need the owner's keys. The first run on `main` is their first real test.
