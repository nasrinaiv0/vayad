#!/usr/bin/env bash
# Sign an app bundle with the Google Play upload key. Usage: sign.sh unsigned.aab signed.aab
set -euo pipefail
scratch=$(mktemp -d "${RUNNER_TEMP:-/tmp}/sign.XXXXXX")
trap 'rm -rf -- "$scratch"' EXIT
umask 077
# A pasted password can end with a line break.
ANDROID_UPLOAD_KEY_PASSWORD=${ANDROID_UPLOAD_KEY_PASSWORD//[$'\r\n']/}
export ANDROID_UPLOAD_KEY_PASSWORD
printf '%s' "$ANDROID_UPLOAD_KEY" | tr -d '[:space:]' | base64 --decode > "$scratch/upload.p12"
jarsigner -keystore "$scratch/upload.p12" -storetype PKCS12 -storepass:env ANDROID_UPLOAD_KEY_PASSWORD \
  -sigalg SHA256withRSA -digestalg SHA-256 -signedjar "$scratch/signed.aab" "$1" upload > "$scratch/log" || {
  echo "The bundle could not be signed." >&2
  exit 1
}
checked=$(jarsigner -verify "$scratch/signed.aab")
grep -q '^jar verified' <<< "$checked"
install -m 644 "$scratch/signed.aab" "$2"
