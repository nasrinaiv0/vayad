#!/usr/bin/env bash
# Sign the archive with Apple's store certificate, check the finished app, then upload it to TestFlight.
# Apple keeps the certificate. Only the App Store Connect key is needed, and it is deleted again here.
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../../.."
build=apps/apple/build
scratch=$(mktemp -d "${RUNNER_TEMP:-/tmp}/testflight.XXXXXX")
trap 'rm -rf -- "$scratch"' EXIT
umask 077
python3 -m tools.app_release apple-key > "$scratch/key.p8"

export_app() {
  python3 -m tools.app_release options "$1" > "$scratch/$1.plist"
  xcodebuild -exportArchive -archivePath "$build/Vayad.xcarchive" -exportPath "$scratch/$1" \
    -exportOptionsPlist "$scratch/$1.plist" -allowProvisioningUpdates -authenticationKeyPath "$scratch/key.p8" \
    -authenticationKeyID "$APP_STORE_CONNECT_KEY_ID" -authenticationKeyIssuerID "$APP_STORE_CONNECT_ISSUER_ID"
}

export_app export
python3 tools/mobile_auth.py apple "$scratch/export/Vayad.ipa"
unzip -q "$scratch/export/Vayad.ipa" -d "$scratch/opened"
python3 apps/apple/scripts/check_entitlements.py --store "$scratch/opened/Payload/Vayad.app"
export_app upload
