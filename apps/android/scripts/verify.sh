#!/usr/bin/env bash
set -euo pipefail
android_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
repo=$(cd -- "$android_dir/../.." && pwd)

npm --prefix "$repo" run build
python3 "$android_dir/scripts/sync_web.py"
cd "$android_dir"
npm exec --offline -- cap sync android
cd android
./gradlew --no-daemon :app:testDebugUnitTest :app:assembleDebug :app:bundleRelease "$@"
output="$repo/artifacts/android"
mkdir -p "$output"
cp app/build/outputs/apk/debug/app-debug.apk "$output/Vayad-debug.apk"
cp app/build/outputs/bundle/release/app-release.aab "$output/Vayad-unsigned.aab"
(
  cd "$output"
  shasum -a 256 Vayad-debug.apk Vayad-unsigned.aab > SHA256SUMS
  git -C "$repo" rev-parse HEAD
  git -C "$repo" status --porcelain
  if [[ -n "${JAVA_HOME:-}" ]]; then
    "$JAVA_HOME/bin/java" -version
  else
    java -version
  fi
) > "$output/toolchain.txt" 2>&1
