# Vayad for iPhone, iPad and Mac (SwiftUI)

The SwiftUI workspace supports iOS and iPadOS 17+ and macOS 14+. A verified account is required to make or change invoices. On iPhone and iPad the sign-in is kept in the Keychain and opens with Face ID, Touch ID or the passcode. The Mac app signs in each time. Only the introduction, Help, policies and account entry are public. Templates and the rest of the workspace require a verified sign-in. The signed-in editor uses the shared Python API for calculations.

See the [mobile acceptance checklist](../../docs/vayad/native-acceptance.md) for simulator tests, manifest assumptions and release evidence. Before you change a screen, read [the base of the app](../../docs/vayad/iphone-base.md).

## App Review access

Tap **Sign in**, then use Sign in with Apple, Continue with Google or **Email me a sign-in code** and the latest six digits sent to that address. Complete any authenticator challenge. The same service verifies identity, plan and device limits for everyone. The device passcode can unlock a saved session.

The owner will provide an ordinary dedicated account and grant complimentary Premium through the MFA console. Follow [store review access](../../docs/vayad/store-review-access.md). Keep sign-in mandatory. Do not submit until repeatable access and paid features are verified.

## iPhone Duo checks

Use [Apple’s preparation guide](https://developer.apple.com/documentation/technologyoverviews/preparing-your-app-for-iphone-duo) and [Duo design guidance](https://developer.apple.com/design/human-interface-guidelines/designing-for-iphone-duo). The iOS 27.1 layout reads active fold divisions in local coordinates. The selected tab, navigation path, editor and sign-in state belong to the same view across size changes. Hardware identity selects the notice platform only. The system handles standard sheets and camera safe areas.

Before release, run the iPhone Duo simulator and a device with Xcode 27.2. Capture both displays, fully open and partly folded in both directions, then rotate and repeat in Split View on each side. Check the following with larger text, right-to-left layout, VoiceOver and the keyboard visible.

- Move between displays mid-entry. Keep typed email and code digits, focus, and resend deadline. Never save or attach real codes.
- Open Notifications, return to the same tab, open an invoice and edit a line. Check the route, client, amounts and unsaved text after each resize. Confirm Back, Close, account, search, notifications and settings remain reachable with vertical controls.
- Check the template carousel, composer, form actions, PDF zoom and print popover. Inspect the camera and fold around the QR scanner, including opening and closing while it is active. Check the app lock covers private content during transitions.

The synthetic geometry and window-resize tests cannot establish physical pose, camera, keyboard or accessibility acceptance.

## Local build

From the repository root:

```sh
python3 tools/prepare-branding.py
python3 apps/apple/scripts/import_app_icon.py
bash apps/apple/scripts/generate_project.sh
open apps/apple/Vayad.xcodeproj
```

Debug builds use `http://127.0.0.1:8765` for public catalog and status requests. Sign-in stays locked on loopback and staging builds. For fictional public previews, run `VAYAD_DEMO_FIXTURES=1 uv run uvicorn services.api.main:app --port 8765` from the repository root. Use synthetic inputs or a stubbed transport for account tests. Keep live account credentials out of tests and simulator captures.

An approved account build uses `VAYAD_API_BASE_URL=https://vayad.nasrinai.com`. Only this exact origin enables the account transport. The manual signed build embeds Vayad’s public Supabase publishable key in `VAYAD_AUTH_KEY`. If that key is absent, the app can read the public configuration from the same origin at `/vayad-auth.json`. Missing or unavailable configuration keeps invoices locked.

## Widgets, Siri and Apple Intelligence

- `VayadWidgets` shows one small file that the app writes to the App Group `group.com.nasrinai.vayad`. It has no sign-in and makes no requests. The file has counts and a time, and amounts only after **Settings › Widgets & Siri › Show amounts**. Figures change when Vayad is open.
- The TestFlight build in GitHub Actions gets its profiles from Apple by itself. Before a signed build with Codemagic, in Apple Developer: create that App Group, add it to the App ID `com.nasrinai.vayad`, create the App ID `com.nasrinai.vayad.widgets` with the same group, and make a new App Store profile for each. Signing fails until then.
- Siri actions are in `Features/VayadIntents.swift`. They need an unlocked phone and cannot save, send or issue anything.
- A billing sentence is read by Apple's on-device model on iOS 26 or later. `InvoiceIdea.grounded` drops every value that is not in the typed text. Without the model, Vayad opens the normal form.
- The simulator checks are unsigned, so they have no Keychain item and no App Group. Try Face ID, the widgets, Siri and Apple's model on a real iPhone.

## TestFlight

GitHub Actions signs the app and uploads it to TestFlight after a merge that changes it. See [app builds](../../docs/vayad/app-builds.md). The Codemagic workflows below stay as a manual alternative.

## Connect the repository to Codemagic

1. In the intended Codemagic account/team, add the GitHub application for `nasrinaiv0/vayad`. When GitHub requests repository selection, limit access to Vayad. Select `codemagic.yaml` and the exact approved candidate revision for the first build.
2. Manually run **Vayad Apple · unsigned builds and tests** (`apple-verify`). It requires no Apple signing credentials. Save the build link, toolchain manifest, simulator app ZIPs and test bundles for iPhone, iPad and macOS.
3. For a signed artifact, import an Apple Distribution certificate and matching App Store provisioning profiles for `com.nasrinai.vayad` and `com.nasrinai.vayad.widgets` into the team's iOS code-signing settings. Keep signing material in Codemagic. Run **Vayad Apple · signed IPA artifact** (`apple-ios-archive`) after owner approval and supply Vayad’s public `sb_publishable_` key. The manual workflow validates the key before signing and verifies the final IPA’s bundle ID, API origin and embedded public key. Never enter a secret or service-role credential in this field. The workflow exports an IPA for review. TestFlight and App Store uploads are separate release actions.

Both workflows pin Xcode 27.2 and use the checksum-verified XcodeGen 2.49.1
release. The GitHub-hosted `xcode-27` runner selects Xcode 27.2 explicitly
and verifies the iOS SDK before building. Review simulator results and
hashes before signing.

The app's privacy manifest declares the required reason for reading and writing its own UserDefaults preferences. Confirm the bundled manifest and the app's current data practices before completing App Store privacy answers. [Apple privacy manifest guidance](https://developer.apple.com/documentation/technotes/tn3183-adding-required-reason-api-entries-to-your-privacy-manifest)

[Codemagic repository connection](https://docs.codemagic.io/getting-started/adding-apps/) · [Native iOS signing](https://docs.codemagic.io/yaml-quick-start/building-a-native-ios-app/)
