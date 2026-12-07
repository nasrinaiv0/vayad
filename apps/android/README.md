# Vayad Android build verification

The Capacitor 9.1.1 shell packages the existing Vayad React build and original
app icon. It targets Android API 37 and supports API 26 and up. The release
application ID is `com.nasrinai.vayad`. Debug builds use
`com.nasrinai.vayad.debug` so they can coexist with a future signed release.

## Build locally

Use Node 24, a full JDK 21, Android SDK Platform 37 and Android Build Tools
37.0.0. Install the locked root and Capacitor dependencies.

```sh
npm ci --ignore-scripts
npm --prefix apps/android ci --ignore-scripts
bash apps/android/scripts/verify.sh
```

The script runs the native unit tests, builds a debug APK and an unsigned
release AAB, and writes their SHA-256 checksums under `artifacts/android/`.
The Gradle wrapper is pinned to 9.8.2 with the published distribution checksum.

## Native integration

The packaged web bundle keeps its browser content security policy. Relative
`/api/v1/` requests use WebView TLS only at the approved Vayad API origin.
The app disables cleartext traffic, file access and backup. It registers a
`VayadSecureSession` bridge for the native authentication handoff.

| Bridge method | Contract |
| --- | --- |
| `read()` | Resolves with `{value: string \| null}` or a storage error. |
| `write({value})` | Stores one UTF-8 session value up to 16 KiB with Android Keystore-backed authenticated encryption. |
| `clear()` | Removes the saved session and its encryption key. |

Claude owns wiring the session adapter and account-switching UI. Device
acceptance still includes verified app links, browser-based Google and Apple
sign-in, refresh, revocation, logout, PDF and share behavior, and accessible
invoice workflows. Play data disclosures and production signing require their
separate approval and exact signed-build evidence.

[Capacitor Android](https://capacitorjs.com/docs/android) · [Android 17](https://developer.android.com/about/versions/17) · [Play target API requirements](https://support.google.com/googleplay/android-developer/answer/11926878)
