# Vayad for iPhone, iPad and Mac (SwiftUI)

The SwiftUI workspace supports iOS and iPadOS 17+ and macOS 14+. A verified account is required to create or edit drafts. The public welcome screen opens read-only templates, Help and policy documents. The signed-in editor uses the shared Python API for calculations.

See the [mobile acceptance checklist](../../docs/vayad/native-acceptance.md) for simulator tests, manifest assumptions and release evidence.

## Local build

From the repository root:

```sh
python3 tools/prepare-branding.py
python3 apps/apple/scripts/import_app_icon.py
bash apps/apple/scripts/generate_project.sh
open apps/apple/Vayad.xcodeproj
```

For local Apple account testing, pass Vayad’s public Supabase publishable key as the Xcode build setting `VAYAD_AUTH_KEY`. If the app has no embedded key it can read the production web build’s `/vayad-auth.json`. A missing or unavailable configuration keeps invoices locked. The manual signed build includes the public key so it can open the sign-in form independently of that file.

Debug builds use the local API at `http://127.0.0.1:8765`. For fictional test data, run `VAYAD_DEMO_FIXTURES=1 uv run uvicorn services.api.main:app --port 8765` from the repository root.

## Connect the repository to Codemagic

1. In the intended Codemagic account/team, add the GitHub application for `nasrinaiv0/vayad`. When GitHub requests repository selection, limit access to Vayad. Select `codemagic.yaml` and the exact approved candidate revision for the first build.
2. Manually run **Vayad Apple · unsigned builds and tests** (`apple-verify`). It requires no Apple signing credentials. Save the build link, toolchain manifest, simulator app ZIPs and test bundles for iPhone, iPad and macOS.
3. For a signed artifact, import an Apple Distribution certificate and matching App Store provisioning profile for `com.nasrinai.vayad` into the team's iOS code-signing settings. Keep signing material in Codemagic. Run **Vayad Apple · signed IPA artifact** (`apple-ios-archive`) after owner approval and supply the approved HTTPS API origin and Vayad’s public `sb_publishable_` key. The manual workflow validates the key before signing and verifies the final IPA’s bundle ID, API origin and embedded public key. Never enter a secret or service-role credential in this field. The workflow exports an IPA for review. TestFlight and App Store uploads are separate release actions.

Both workflows pin Xcode 27.2 and use the checksum-verified XcodeGen 2.49.1
release. The GitHub-hosted `xcode-27` runner selects Xcode 27.2 explicitly
and verifies the iOS SDK before building. Review simulator results and
hashes before signing.

The app's privacy manifest declares the required reason for reading and writing its own UserDefaults preferences. Confirm the bundled manifest and the app's current data practices before completing App Store privacy answers. [Apple privacy manifest guidance](https://developer.apple.com/documentation/technotes/tn3183-adding-required-reason-api-entries-to-your-privacy-manifest)

[Codemagic repository connection](https://docs.codemagic.io/getting-started/adding-apps/) · [Native iOS signing](https://docs.codemagic.io/yaml-quick-start/building-a-native-ios-app/)
