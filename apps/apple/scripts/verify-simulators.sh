#!/usr/bin/env bash
# Both the manual Codemagic build and public PR checks use the same Xcode scheme.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
mkdir -p build
simulator_id() {
  xcrun simctl list devices available --json | python3 -c '
import json, sys
family = sys.argv[1] + " "
devices = json.load(sys.stdin)["devices"]
ios = ".iOS-"
runtimes = sorted(
    (key for key in devices if ios in key),
    key=lambda key: tuple(map(int, key.split(ios)[1].split("-"))),
    reverse=True,
)
for runtime in runtimes:
    for device in devices[runtime]:
        if device["name"].startswith(family) and device["isAvailable"]:
            print(device["udid"])
            sys.exit(0)
sys.exit(f"No available {family.strip()} simulator")
' "$1"
}

for family in iPhone iPad; do
  udid=$(simulator_id "$family")
  target=$(echo "$family" | tr '[:upper:]' '[:lower:]')
  bundle="build/$target/Build/Products/Debug-iphonesimulator/Vayad.app"
  echo "$family simulator $udid" | tee -a build/toolchain.txt
  xcodebuild test -project Vayad.xcodeproj -scheme Vayad \
    -destination "platform=iOS Simulator,id=$udid" -parallel-testing-enabled NO \
    -derivedDataPath "build/$target" -resultBundlePath "build/$target.xcresult" \
    CODE_SIGNING_ALLOWED=NO
  plutil -lint "$bundle/PrivacyInfo.xcprivacy"
  cmp "$bundle/documents.json" ../../contracts/policies/documents.json
  cmp "$bundle/catalog.json" ../../contracts/markets/catalog.json
  ditto -c -k --keepParent "$bundle" "build/Vayad-${target}simulator.zip"
  if [[ "${VAYAD_CAPTURE_WELCOME:-}" == "1" ]]; then
    # Use only clean CI simulators. The public landing page needs no credentials.
    xcrun simctl bootstatus "$udid" -b
    xcrun simctl install "$udid" "$bundle"
    xcrun simctl launch --terminate-running-process "$udid" com.nasrinai.vayad
    # Wait for SwiftUI to present the first frame on a cold simulator.
    sleep 3
    xcrun simctl io "$udid" screenshot "build/$target-welcome.png"
    xcrun simctl shutdown "$udid"
  fi
done
shasum -a 256 build/Vayad-iphonesimulator.zip build/Vayad-ipadsimulator.zip > build/artifact-sha256.txt
