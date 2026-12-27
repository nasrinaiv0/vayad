#!/usr/bin/env bash
# Build the release app for real iPhones and iPads. Pull requests check it this way, and TestFlight gets the same build.
# No Apple key is used here. Usage: archive.sh [build number]
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
number=${1:-1}
if [[ ! $number =~ ^[1-9][0-9]*(\.[0-9]+)?$ ]]; then
  echo "The build number must look like 12 or 12.1." >&2
  exit 2
fi
archive=build/Vayad.xcarchive
rm -rf -- "$archive"
xcodebuild archive -project Vayad.xcodeproj -scheme Vayad -configuration Release \
  -destination 'generic/platform=iOS' -archivePath "$archive" -derivedDataPath build/device \
  CODE_SIGNING_ALLOWED=NO CURRENT_PROJECT_VERSION="$number" VAYAD_AUTH_KEY="${VAYAD_AUTH_KEY:-}"

# Xcode reads what the app may use, such as Sign in with Apple, from this local signature when it signs for the store.
app=$archive/Products/Applications/Vayad.app
shopt -s nullglob
for extension in "$app"/PlugIns/*.appex; do
  name=$(basename "$extension" .appex)
  codesign --force --sign - --entitlements "$name/$name.entitlements" "$extension"
done
codesign --force --sign - --entitlements SignIn-iOS.entitlements "$app"
python3 scripts/check_entitlements.py --build "$number" "$app"
