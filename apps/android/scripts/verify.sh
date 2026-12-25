#!/usr/bin/env bash
set -euo pipefail
android_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
repo=$(cd -- "$android_dir/../.." && pwd)

auth=0
if [[ "${1:-}" == --require-auth ]]; then
  shift
  auth=1
  export VAYAD_AUTH_KEY="${VITE_SUPABASE_PUBLISHABLE_KEY:-${NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:-}}"
  python3 "$repo/tools/mobile_auth.py" android
fi
npm --prefix "$repo" run build
if ((auth)) && [[ ! -s "$repo/dist/vayad-auth.json" ]]; then
  echo 'The web build is missing public sign-in configuration for the Vayad project.' >&2
  exit 1
fi
python3 "$android_dir/scripts/sync_web.py"
cd "$android_dir"
npm exec --offline -- cap sync android
cd android
./gradlew --no-daemon :app:testDebugUnitTest :app:assembleDebug :app:bundleRelease "$@"
output="$repo/artifacts/android"
mkdir -p "$output"
cp app/build/outputs/apk/debug/app-debug.apk "$output/Vayad-debug.apk"
cp app/build/outputs/bundle/release/app-release.aab "$output/Vayad-unsigned.aab"
if ((auth)); then
  for package in "$output/Vayad-debug.apk" "$output/Vayad-unsigned.aab"; do
    python3 "$repo/tools/mobile_auth.py" android "$package"
  done
fi
(
  cd "$output"
  shasum -a 256 Vayad-debug.apk Vayad-unsigned.aab > SHA256SUMS
  git -C "$repo" rev-parse HEAD
  git -C "$repo" status --porcelain
  python3 -c 'import json, sys; print("Android build number", json.load(open(sys.argv[1]))["elements"][0]["versionCode"])' \
    "$android_dir/android/app/build/outputs/apk/debug/output-metadata.json"
  if ((auth)); then echo "Public sign-in configuration checked"; else echo "Packaging only, sign-in configuration unverified"; fi
  if [[ -n "${JAVA_HOME:-}" ]]; then
    "$JAVA_HOME/bin/java" -version
  else
    java -version
  fi
) > "$output/toolchain.txt" 2>&1
