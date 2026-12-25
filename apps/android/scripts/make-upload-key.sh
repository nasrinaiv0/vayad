#!/usr/bin/env bash
# Make the key that signs Vayad for Google Play. Run this once, on your own computer. It needs only openssl.
# Usage: bash apps/android/scripts/make-upload-key.sh [folder]
set -euo pipefail
folder=${1:-"$HOME/Vayad Android key"}
if [[ -e $folder ]]; then
  echo "$folder already exists. An existing key is never replaced." >&2
  exit 1
fi
umask 077
mkdir -p -- "$folder"
scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT
openssl rand -hex 24 > "$folder/ANDROID_UPLOAD_KEY_PASSWORD.txt"
# Google asks for at least 25 years. This lasts 30.
openssl req -x509 -newkey rsa:4096 -nodes -sha256 -days 10957 -subj '/CN=Vayad upload key' \
  -keyout "$scratch/key.pem" -out "$scratch/certificate.pem" 2>/dev/null
openssl pkcs12 -export -name upload -inkey "$scratch/key.pem" -in "$scratch/certificate.pem" \
  -out "$folder/upload.p12" -passout "file:$folder/ANDROID_UPLOAD_KEY_PASSWORD.txt"
openssl base64 -A -in "$folder/upload.p12" -out "$folder/ANDROID_UPLOAD_KEY.txt"
cat <<TEXT
The key is in: $folder

Add these two in GitHub, under the app-stores environment. Paste the whole content of each file:
  ANDROID_UPLOAD_KEY
  ANDROID_UPLOAD_KEY_PASSWORD

Keep a copy of the folder somewhere private, such as your password manager. Never send it to anyone.
TEXT
