# Vayad for iPhone, iPad and Mac (SwiftUI)

The SwiftUI workspace supports iOS and iPadOS 17+ and macOS 14+. It uses the same Python API as the web app for financial calculations.

## Local build

From the repository root:

```sh
brew install xcodegen
python3 tools/prepare-branding.py
python3 apps/apple/scripts/import_app_icon.py
cd apps/apple
xcodegen generate
open Vayad.xcodeproj
```

Debug builds use the local API at `http://127.0.0.1:8765`. For fictional test data, run `VAYAD_DEMO_FIXTURES=1 uv run uvicorn services.api.main:app --port 8765` from the repository root.

## Connect the repository to Codemagic

1. In the intended Codemagic account/team, add the GitHub application for `nasrinaiv0/vayad`. When GitHub requests repository selection, limit access to Vayad. Select `codemagic.yaml` and the exact approved candidate revision for the first build.
2. Manually run **Vayad Apple · unsigned builds and tests** (`apple-verify`). It requires no Apple signing credentials. Save the build link, commit SHA, iPhone simulator app ZIP and test result bundles. The iPad compile and Mac tests run on the same job.
3. For a signed artifact, import an Apple Distribution certificate and matching App Store provisioning profile for `com.nasrinai.vayad` into the team's iOS code-signing settings. Keep signing material in Codemagic. Run **Vayad Apple · signed IPA artifact** (`apple-ios-archive`) after owner approval and supply the approved HTTPS API origin. The workflow exports an IPA for review. TestFlight and App Store uploads are separate release actions.

Both workflows are manual. The first macOS run is the native compile gate. Review the simulator result before spending build minutes on signing. Record Xcode version, test results and artifact names in the PR.

The app's privacy manifest declares the required reason for reading and writing its own UserDefaults preferences. Confirm the bundled manifest and the app's current data practices before completing App Store privacy answers. [Apple privacy manifest guidance](https://developer.apple.com/documentation/technotes/tn3183-adding-required-reason-api-entries-to-your-privacy-manifest)

[Codemagic repository connection](https://docs.codemagic.io/getting-started/adding-apps/) · [Native iOS signing](https://docs.codemagic.io/yaml-quick-start/building-a-native-ios-app/)
