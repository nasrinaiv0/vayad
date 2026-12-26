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

Apple can still refuse an Admin key. Then Vayad signs with a certificate of its own. Make its key once, on a Mac or Linux computer or in the iSH app on an iPhone:

```sh
openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out ~/vayad-apple.pem
```

Add the whole file to the `app-stores` environment as `APPLE_CERTIFICATE_KEY`, and keep a private copy. The next build does the rest:

- It asks Apple for one **Apple Distribution** certificate and reuses it for every later build. It makes a new one only after the old one expires.
- If the team has no place left for that kind, it asks for an **iOS Distribution** certificate instead. Apple lists the two as separate kinds, and both can sign an iPhone app for the store.
- It makes a fresh store profile for each part of the app, named `Vayad GitHub com.nasrinai.vayad…`, and replaces only those.
- It never revokes a certificate. Apple can reject builds that wait for review once theirs is revoked.

Apple allows a team only a few certificates of each kind. If both are full, the first job stops with `The Apple team has no place for Vayad's certificate` and says how many there are and when they end. It costs no Mac. Then free a place. At developer.apple.com, open **Certificates** and look at the **Distribution** rows. Revoke one only when no app or build service still signs with it. Apps already on the App Store aren't affected, but Apple can reject builds that wait for review.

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

Without `APPLE_CERTIFICATE_KEY`, the same first job says whether the saved App Store Connect key has Admin access and how many certificates the team has. Apple can refuse an Admin key too. Some developers report that only Apple could change that.

## State on 26 December 2026

- **Android.** `Vayad-android-106.aab` is the signed bundle of the release of 26 December. No bundle has been uploaded to Google Play or installed yet.
- **iPhone.** App Store Connect accepts the owner's key and the app builds, but no build has been signed for the store or uploaded yet. Apple refused to share its certificate twice, the second time after `APPLE_CERTIFICATE_KEY` was removed. In between it refused to make a new **Apple Distribution** certificate because the team already has one. The next build with `APPLE_CERTIFICATE_KEY` also tries the other kind. That has not been tried with Apple.
- Signing with Vayad's own certificate was only practised on a Mac with a made-up one.
