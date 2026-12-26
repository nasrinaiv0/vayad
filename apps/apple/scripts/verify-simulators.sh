#!/usr/bin/env bash
# Both the manual Codemagic build and public PR checks use the same Xcode scheme.
# Pass one family to test it alone. The public checks give each family its own Mac.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
mkdir -p build
sdk=$(xcrun --sdk iphonesimulator --show-sdk-version)

families=("$@")
[[ $# -gt 0 ]] || families=(iPhone iPad)
for family in "${families[@]}"; do
  case "$family" in iPhone | iPad) ;; *) echo "Unknown device family: $family" >&2; exit 2 ;; esac
  udid=$(xcrun simctl list devices available --json | python3 scripts/select_simulator.py "$family" "$sdk")
  target=$(echo "$family" | tr '[:upper:]' '[:lower:]')
  bundle="build/$target/Build/Products/Debug-iphonesimulator/Vayad.app"
  echo "$family simulator $udid" | tee -a build/toolchain.txt
  python3 scripts/boot_simulator.py "$udid"
  tested=0
  xcodebuild test -project Vayad.xcodeproj -scheme VayadSimulator \
    -destination "platform=iOS Simulator,id=$udid" -parallel-testing-enabled NO \
    -derivedDataPath "build/$target" -resultBundlePath "build/$target.xcresult" \
    CODE_SIGNING_ALLOWED=NO || tested=$?
  if [[ $tested -ne 0 ]]; then
    # Keep the named pictures of a failed run, then stop with its result.
    if [[ "${VAYAD_CAPTURE_WELCOME:-}" == "1" ]]; then
      xcrun xcresulttool export attachments --path "build/$target.xcresult" --output-path "build/$target-reader-attachments" \
        && python3 scripts/reader_screens.py "build/$target-reader-attachments" "$target" || true
    fi
    exit "$tested"
  fi
  plutil -lint "$bundle/PrivacyInfo.xcprivacy"
  cmp "$bundle/documents.json" ../../contracts/policies/documents.json
  cmp "$bundle/catalog.json" ../../contracts/markets/catalog.json
  cmp "$bundle/premium-collection.json" ../../contracts/templates/premium-collection.json
  ditto -c -k --keepParent "$bundle" "build/Vayad-${target}simulator.zip"
  if [[ "${VAYAD_CAPTURE_WELCOME:-}" == "1" ]]; then
    # Only the named, account-free screenshots can leave the runner.
    # Never export an entire test report or upload troubleshooting attachments.
    attachments="build/$target-reader-attachments"
    xcrun xcresulttool export attachments --path "build/$target.xcresult" --output-path "$attachments"
    python3 scripts/reader_screens.py "$attachments" "$target"
    # Use only clean CI simulators. The public landing page needs no credentials.
    xcrun simctl bootstatus "$udid" -b
    xcrun simctl install "$udid" "$bundle"
    # The introduction has its own pictures. Mark it as seen to reach the page behind it.
    xcrun simctl launch --terminate-running-process "$udid" com.nasrinai.vayad -vayad.film.seen YES
    # Wait for SwiftUI to present the first frame on a cold simulator.
    sleep 3
    xcrun simctl io "$udid" screenshot "build/$target-welcome.png"
    xcrun simctl shutdown "$udid"
  fi
done
shasum -a 256 build/Vayad-*simulator.zip > build/artifact-sha256.txt
