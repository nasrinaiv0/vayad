#!/usr/bin/env bash
# Practise signing on a Mac with a certificate made up here. No Apple account or key is used.
# Usage: try-signing.sh path/to/Vayad.app
set -euo pipefail
app=$(cd -- "$1" && pwd)
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../../.."
scratch=$(mktemp -d "${RUNNER_TEMP:-/tmp}/practice.XXXXXX")
trap 'security delete-keychain "$scratch/signing.keychain-db" 2> /dev/null || true; rm -rf -- "$scratch"' EXIT
umask 077
openssl version
python3 - "$scratch" <<'PYTHON'
import subprocess
import sys
from pathlib import Path

from tools import app_release, apple_signing

folder = Path(sys.argv[1])
key = subprocess.run(["openssl", "genpkey", "-algorithm", "RSA", "-pkeyopt", "rsa_keygen_bits:2048"], check=True, capture_output=True).stdout
point = subprocess.run(["openssl", "genpkey", "-algorithm", "EC", "-pkeyopt", "ec_paramgen_curve:P-256"], check=True, capture_output=True).stdout
app_release.token({"APP_STORE_CONNECT_KEY_ID": "PRACTICE", "APP_STORE_CONNECT_ISSUER_ID": "PRACTICE",
                   "APP_STORE_CONNECT_PRIVATE_KEY": point.decode()}, 0)
(folder / "key.pem").write_bytes(key)
(folder / "request.pem").write_text(apple_signing.request(key))
(folder / "use.cnf").write_text("keyUsage = critical, digitalSignature\nextendedKeyUsage = critical, codeSigning\n")
certificate = subprocess.run(["openssl", "x509", "-req", "-in", str(folder / "request.pem"), "-signkey", str(folder / "key.pem"),
                              "-days", "2", "-extfile", str(folder / "use.cnf")], check=True, capture_output=True).stdout
apple_signing.pack(key, certificate, folder)
PYTHON
bash apps/apple/scripts/signing-keychain.sh "$scratch"
cp -R "$app" "$scratch/Vayad.app"
codesign --force --sign Vayad --keychain "$scratch/signing.keychain-db" --timestamp=none "$scratch/Vayad.app"
codesign --display --verbose=2 "$scratch/Vayad.app" 2>&1 | grep -x 'Authority=Vayad'
# Apple's store certificates are only trusted together with this one, which GitHub's Macs should already have.
security find-certificate -a -c "Apple Worldwide Developer Relations Certification Authority" -p |
  awk '/BEGIN/ { file = sprintf("%s/apple%d.pem", folder, ++count) } { print > file }' folder="$scratch"
for file in "$scratch"/apple*.pem; do openssl x509 -in "$file" -noout -subject -enddate; done | tee "$scratch/apple.txt"
grep -q 'OU *= *G3' "$scratch/apple.txt"
echo "Signing works on this Mac."
# Confirm that this Xcode installation has the App Store delivery commands. No validation or upload in a PR.
xcrun --find altool
xcrun altool --help > "$scratch/altool.txt" 2>&1
for option in --validate-app --upload-app --apiKey --apiIssuer; do
  grep -Fq -- "$option" "$scratch/altool.txt" || { echo "altool is missing $option" >&2; exit 1; }
done
echo "App Store validation and upload commands are available."
