#!/usr/bin/env bash
# Sign once. Check, validate and upload exactly that IPA using the protected main workflow.
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../../.."
umask 077
archive=apps/apple/build/Vayad.xcarchive
app=$archive/Products/Applications/Vayad.app
: "${BUILD:?Missing the expected TestFlight build number}"
if [[ ! ${APP_STORE_CONNECT_KEY_ID:-} =~ ^[A-Z0-9]{10}$ ]]; then
  echo "Check APP_STORE_CONNECT_KEY_ID in app-stores." >&2
  exit 2
fi
scratch=$(mktemp -d "${RUNNER_TEMP:-/tmp}/testflight.XXXXXX")
trap 'security delete-keychain "$scratch/signing/signing.keychain-db" 2> /dev/null || true; rm -rf -- "$scratch"' EXIT
export API_PRIVATE_KEYS_DIR="$scratch/private_keys"
mkdir "$API_PRIVATE_KEYS_DIR"
key="$API_PRIVATE_KEYS_DIR/AuthKey_$APP_STORE_CONNECT_KEY_ID.p8"
python3 -m tools.app_release apple-key > "$key"
python3 apps/apple/scripts/check_entitlements.py --build "$BUILD" "$app"

own=
if [[ ${APPLE_CERTIFICATE_KEY:-} == *[![:space:]]* ]]; then
  own=$scratch/signing
  mkdir "$own"
  python3 -m tools.apple_signing prepare "$app" "$own"
fi
unset APPLE_CERTIFICATE_KEY APP_STORE_CONNECT_PRIVATE_KEY
if [[ -n $own ]]; then
  python3 apps/apple/scripts/check_entitlements.py --profiles "$own" --build "$BUILD" "$app"
  bash apps/apple/scripts/signing-keychain.sh "$own"
fi

python3 -m tools.app_release options export ${own:+"$own"} > "$scratch/options.plist"
if ! xcodebuild -exportArchive -archivePath "$archive" -exportPath "$scratch/export" \
    -exportOptionsPlist "$scratch/options.plist" -allowProvisioningUpdates -authenticationKeyPath "$key" \
    -authenticationKeyID "$APP_STORE_CONNECT_KEY_ID" -authenticationKeyIssuerID "$APP_STORE_CONNECT_ISSUER_ID"; then
  [[ -n $own ]] || echo "::error title=Store export failed::If Apple refused cloud signing, check APPLE_CERTIFICATE_KEY. See docs/vayad/app-builds.md."
  exit 1
fi

ipa=$scratch/export/Vayad.ipa
digest() { shasum -a 256 "$ipa" | cut -d' ' -f1; }
checked=$(digest)
python3 tools/mobile_auth.py apple "$ipa"
unzip -q "$ipa" -d "$scratch/opened"
python3 apps/apple/scripts/check_entitlements.py --store --build "$BUILD" "$scratch/opened/Payload/Vayad.app"
version=$(python3 -c 'import plistlib, sys; print(plistlib.loads(open(sys.argv[1], "rb").read())["CFBundleShortVersionString"])' \
  "$scratch/opened/Payload/Vayad.app/Info.plist")
echo "Checked version $version build $BUILD, IPA SHA-256 $checked"

deliver() {
  if [[ -z $checked || $(digest) != "$checked" ]]; then
    echo "The IPA changed after the package check. Stopping." >&2
    exit 1
  fi
  # altool also looks for private_keys in the working directory.
  (cd "$scratch" && xcrun altool "$1" -f "$ipa" -t ios \
    --apiKey "$APP_STORE_CONNECT_KEY_ID" --apiIssuer "$APP_STORE_CONNECT_ISSUER_ID")
}
deliver --validate-app
deliver --upload-app

# Only pass the checked IPA's identity to the read-only job after transport succeeds.
if [[ -n ${GITHUB_OUTPUT:-} ]]; then
  printf 'version=%s\nbuild=%s\n' "$version" "$BUILD" >> "$GITHUB_OUTPUT"
fi
if [[ -n ${GITHUB_STEP_SUMMARY:-} ]]; then
  printf 'Uploaded Vayad %s build %s from `%s`. Apple processing is pending.\n\nIPA SHA-256 `%s`\n' \
    "$version" "$BUILD" "${GITHUB_SHA:-local}" "$checked" >> "$GITHUB_STEP_SUMMARY"
fi
