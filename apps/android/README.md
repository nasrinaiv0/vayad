# Vayad Android build verification

The Capacitor 9.2.0 shell packages the Vayad React build. It compiles
against API 37.2, targets API 37 and supports API 26 and up. The release
application ID is `com.nasrinai.vayad`. Debug builds use
`com.nasrinai.vayad.debug` so they can coexist with a future signed release.

## Build locally

Use Node 24, a full JDK 21, Android SDK platforms 37.0 (Capacitor) and
37.2 (app), and Build Tools 37.0.0. Install the locked root and Capacitor dependencies.

```sh
npm ci --ignore-scripts
npm --prefix apps/android ci --ignore-scripts
bash apps/android/scripts/verify.sh
```

The script runs the native unit tests, builds a debug APK and an unsigned
release AAB, and writes their SHA-256 checksums under `artifacts/android/`.
The build uses Android Gradle Plugin 9.5.3 and Gradle 9.9.4. The wrapper
checks the distribution against its published SHA-256 digest.

## Build for Google Play

GitHub Actions builds and signs the AAB after a merge that changes the app. Download it from the finished run. See [app builds](../../docs/vayad/app-builds.md).

## Recheck the Android toolchain lock

Capacitor 9.2.0 still requests an older `plist` through several CLI paths.
`apps/android/package.json` pins the MIT-licensed `plist` 5.0.1 for
[GHSA-rwwr-mcmf-whxp](https://github.com/advisories/GHSA-rwwr-mcmf-whxp).
It runs in the Node build tools. The Swift app builds separately.
When upgrading Capacitor, remove the override in an isolated checkout
and regenerate the lock. Retire the pin only after all dependency paths
resolve to patched versions, both XML interfaces work on the CI Node version,
and the normal Android build and emulator checks pass.

After a clean install, run these checks from the repository root.

```sh
npm --prefix apps/android audit --audit-level=low
npm --prefix apps/android ls plist
(
  cd apps/android || exit 1
  node <<'JS'
const assert = require('node:assert/strict')
const plist = require('plist')
const simple = require('simple-plist')
const data = {label: 'Vayad & Co', enabled: true, fields: ['name', 'total'], count: 2}
assert.deepEqual(plist.parse(plist.build(data)), data)
assert.deepEqual(simple.parse(simple.stringify(data)), data)
JS
)
```

## Check sign-in packaging

For an authenticated build, supply the Vayad project URL in `VITE_SUPABASE_URL`
and its public `sb_publishable_` value in `VITE_SUPABASE_PUBLISHABLE_KEY`.
The matching `NEXT_PUBLIC_SUPABASE_` names also work. Run
`bash apps/android/scripts/verify.sh --require-auth`. This checks the public
configuration in both the APK and AAB against the bundled JavaScript. Use
only the publishable key. The default local command also supports a public
preview build with the account locked.

GitHub verification runs the emulator and adb in a loopback-only Linux network
namespace with a synthetic public key. The check opens Sign in and verifies the Apple, Google and email code controls before navigating back. It rejects guest access and password entry. It never enters credentials.
A real session requires a separate test on an authorized device.

## Native integration

The introduction never requests Android immersive mode. On a new device that
would display a system confirmation over the film. The VayadBars bridge accepts
only the dark or light choice and matches the native background and icon contrast
to the page. System navigation stays available. Check the clock, Back and the
return to the chosen theme on a fresh install and after rotating the phone.

The packaged web bundle keeps its browser content security policy. Relative
`/api/v1/` requests use WebView TLS only at the approved Vayad API origin.
The app disables cleartext traffic, file access and backup. It registers a
`VayadSecureSession` bridge for the native authentication handoff.

| Bridge method | Contract |
| --- | --- |
| `read()` | Resolves with `{value: string \| null}` or a storage error. |
| `write({value})` | Stores one UTF-8 session value up to 16 KiB with Android Keystore-backed authenticated encryption. |
| `clear()` | Removes the saved session and its encryption key. |

The built-in Premium designs come from the same data-free catalog as the
service in `contracts/templates/premium-collection.json`. Templates and invoice tools require sign-in.
The installed web build uses the Keystore bridge for the session and keeps
the short-lived provider verifier encrypted across app restarts. A missing bridge disables sign-in. Email codes remain available alongside Apple and Google. See the [provider return checklist](../../docs/vayad/android-provider-sign-in.md).
Document exports check session ownership after returning from the system picker.
Sharing opens Android's own share window. `SharedFiles` lends that one file
through a `FileProvider`. Files older than an hour go with the next share.
The public legal, deletion and support pages are packaged for offline reading.

The [acceptance checklist](../../docs/vayad/native-acceptance.md) covers the
isolated emulator run, on-device verification, privacy review and store gates.

[Capacitor Android](https://capacitorjs.com/docs/android) · [Android 17](https://developer.android.com/about/versions/17) · [Play target API requirements](https://support.google.com/googleplay/android-developer/answer/11926878)
