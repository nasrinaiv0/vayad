#!/usr/bin/env bash
# Sign the archive for the store, check the finished app, then upload it to TestFlight.
# With APPLE_CERTIFICATE_KEY it is signed with Vayad's own certificate. Without it, with the one Apple keeps.
# Every key is deleted again here.
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../../.."
build=apps/apple/build
scratch=$(mktemp -d "${RUNNER_TEMP:-/tmp}/testflight.XXXXXX")
trap 'security delete-keychain "$scratch/signing/signing.keychain-db" 2> /dev/null || true; rm -rf -- "$scratch"' EXIT
umask 077
python3 -m tools.app_release apple-key > "$scratch/key.p8"

own=
if [[ ${APPLE_CERTIFICATE_KEY:-} == *[![:space:]]* ]]; then
  own=$scratch/signing
  app=$build/Vayad.xcarchive/Products/Applications/Vayad.app
  mkdir "$own"
  python3 -m tools.apple_signing prepare "$app" "$own"
  python3 apps/apple/scripts/check_entitlements.py --profiles "$own" "$app"
  bash apps/apple/scripts/signing-keychain.sh "$own"
  unset APPLE_CERTIFICATE_KEY
fi

export_app() {
  python3 -m tools.app_release options "$1" ${own:+"$own"} > "$scratch/$1.plist"
  xcodebuild -exportArchive -archivePath "$build/Vayad.xcarchive" -exportPath "$scratch/$1" \
    -exportOptionsPlist "$scratch/$1.plist" -allowProvisioningUpdates -authenticationKeyPath "$scratch/key.p8" \
    -authenticationKeyID "$APP_STORE_CONNECT_KEY_ID" -authenticationKeyIssuerID "$APP_STORE_CONNECT_ISSUER_ID"
}

if ! export_app export; then
  [[ -n $own ]] || echo "::error title=Apple didn't share its store certificate::Add APPLE_CERTIFICATE_KEY. See docs/vayad/app-builds.md."
  exit 1
fi
python3 tools/mobile_auth.py apple "$scratch/export/Vayad.ipa"
unzip -q "$scratch/export/Vayad.ipa" -d "$scratch/opened"
python3 apps/apple/scripts/check_entitlements.py --store "$scratch/opened/Payload/Vayad.app"
export_app upload
