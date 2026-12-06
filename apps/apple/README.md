# Vayad for iPhone, iPad and Mac (SwiftUI)

Native multiplatform app: one SwiftUI target for iOS 17+, iPadOS 17+ and macOS 14+. It uses the
platform's own UI (tab bar, navigation stacks with large titles, search, lists, forms, pickers,
sheets, share sheet, Swift Charts, SF Symbols, Dynamic Type, and Liquid Glass automatically when
built with the iOS 26 / macOS 26 SDK). It talks to the same Python API as the web app; every
financial total is computed by the service, never on device.

## Build

```bash
brew install xcodegen
python3 tools/prepare-branding.py            # verifies the original branding archives
python3 apps/apple/scripts/import_app_icon.py # copies the approved app icon into the catalog
cd apps/apple && xcodegen generate && open Vayad.xcodeproj
```

Debug builds call `http://127.0.0.1:8765` (run `VAYAD_DEMO_FIXTURES=1 uv run uvicorn services.api.main:app --port 8765`).
Release builds call `https://vayad.nasrinai.com`.

## CI (Codemagic)

`codemagic.yaml` at the repository root has two manual-only workflows (no triggers):

- `apple-verify`: unsigned iPhone simulator build and tests, iPad simulator build, Mac build and tests.
- `apple-testflight`: signed upload. Needs the owner's App Store Connect integration first.

## Status

Written in a Linux session without Xcode, so it **has not been compiled yet**. The first
`apple-verify` run is the compile gate. Expect small fixes on that first run. Sign-in, issuance,
live email and payments stay off, matching the web app.
