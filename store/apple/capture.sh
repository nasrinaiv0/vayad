#!/usr/bin/env bash
# Photograph the Apple app with a made-up business. Needs a Mac with Xcode.
# Usage: store/apple/capture.sh iPhone|iPad|iPhoneDuo
set -euo pipefail
family=${1:?Say iPhone, iPad or iPhoneDuo}
root=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
case "$family" in
  iPhone) model='^iPhone 17 Pro Max$' ;;
  iPad) model='^iPad Pro 13-inch \(M4\)$' ;;
  iPhoneDuo) model='^iPhone Duo$' ;;
  *) echo "Say iPhone, iPad or iPhoneDuo" >&2; exit 2 ;;
esac
out="$root/store/build/$family"
rm -rf "$out" && mkdir -p "$out"
(cd "$root" && uv run --locked --no-dev --python 3.14.4 python -m store.apple.preview "$out")
cp "$root/store/apple/StoreScreensTests.swift" "$root/apps/apple/VayadTests/"
trap 'rm -f "$root/apps/apple/VayadTests/StoreScreensTests.swift"' EXIT
bash "$root/apps/apple/scripts/generate_project.sh"

sdk=$(xcrun --sdk iphonesimulator --show-sdk-version)
read -r type runtime < <(xcrun simctl list runtimes available --json | python3 "$root/store/apple/device.py" "$model" "$sdk")
udid=$(xcrun simctl create "Vayad store $family" "$type" "$runtime")
echo "$family: $type on $runtime"
python3 "$root/apps/apple/scripts/boot_simulator.py" "$udid"
xcrun simctl status_bar "$udid" override --time 9:41 --dataNetwork wifi --wifiMode active --wifiBars 3 \
  --cellularMode active --cellularBars 4 --batteryState charged --batteryLevel 100
xcrun simctl ui "$udid" appearance light

# The test says when a screen is ready and waits until its picture is taken.
photographer() {
  local ready name
  while sleep 0.3; do
    for ready in "$out"/*.ready; do
      [[ -e "$ready" ]] || continue
      name=$(basename "$ready" .ready)
      [[ -e "$out/$name.taken" || -e "$out/$name.failed" ]] && continue
      if python3 "$root/store/apple/camera.py" "$family" "$udid" "$ready"; then
        touch "$out/$name.taken"
      else
        touch "$out/$name.failed"
      fi
    done
  done
}
photographer & camera=$!

tested=0
# Every request is answered inside the test. The key is a made-up public one.
TEST_RUNNER_STORE_FOLDER="$out" xcodebuild test -project "$root/apps/apple/Vayad.xcodeproj" -scheme VayadSimulator \
  -destination "platform=iOS Simulator,id=$udid" -parallel-testing-enabled NO -derivedDataPath "$root/store/build/derived-$family" \
  -only-testing:VayadTests/StoreScreensTests CODE_SIGNING_ALLOWED=NO \
  VAYAD_API_BASE_URL=https://vayad.nasrinai.com VAYAD_AUTH_KEY=sb_publishable_store_pictures || tested=$?
kill "$camera"
xcrun simctl shutdown "$udid"
[[ $tested -eq 0 ]] || exit "$tested"
for picture in "$out"/*.png; do
  read -r width height < <(sips -g pixelWidth -g pixelHeight "$picture" | awk '/pixel/{print $2}' | xargs)
  size=$(cat "${picture%.png}.ready")
  [[ "$width $height" == "$size" ]] || { echo "$picture is $width x $height, not $size" >&2; exit 1; }
done
# The Premium regression tests also visit screens. Only these free captures belong in the listing.
mkdir -p "$out/listing"
for name in preview invoice line dates import number sender invoice-dark; do
  test -s "$out/$name.png"
  mv "$out/$name.png" "$out/listing/"
done
ls -l "$out/listing/"*.png
