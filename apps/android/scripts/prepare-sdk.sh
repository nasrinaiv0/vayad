#!/usr/bin/env bash
# Prepare GitHub's Ubuntu runner for the Android build: Java 21, the exact SDK and the locked packages.
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../../.."
echo "JAVA_HOME=$JAVA_HOME_21_X64" >> "$GITHUB_ENV"
export JAVA_HOME="$JAVA_HOME_21_X64"
# The hosted SDK's command-line tools aren't on PATH by default.
manager="$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager"
if [[ ! -x "$manager" ]]; then
  manager=$(find "$ANDROID_HOME/cmdline-tools" -path '*/bin/sdkmanager' -type f | sort -V | tail -1)
fi
test -x "$manager"
"$manager" --sdk_root="$ANDROID_HOME" 'cmdline-tools;24.0' </dev/null
tools="$ANDROID_HOME/cmdline-tools/24.0/bin"
test -x "$tools/avdmanager"
printf '%s\n' "$JAVA_HOME/bin" "$tools" >> "$GITHUB_PATH"
"$tools/sdkmanager" --sdk_root="$ANDROID_HOME" 'platforms;android-37.0' 'platforms;android-37.2' 'build-tools;37.0.0' </dev/null
test -s "$ANDROID_HOME/platforms/android-37.2/android.jar"
npm ci --ignore-scripts --no-audit --no-fund
npm --prefix apps/android ci --ignore-scripts --no-audit --no-fund
