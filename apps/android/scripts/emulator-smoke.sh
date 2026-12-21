#!/usr/bin/env bash
# Run only on a new, disposable GitHub-hosted Linux runner. Never select a physical device.
set -euo pipefail
[[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_ENVIRONMENT:-}" == github-hosted ]]
cd "$(dirname "${BASH_SOURCE[0]}")/../../.."
export PATH="$ANDROID_HOME/emulator:$ANDROID_HOME/platform-tools:$PATH"
export ANDROID_AVD_HOME="$RUNNER_TEMP/avd"
mkdir -p "$ANDROID_AVD_HOME"
if [[ ! -w /dev/kvm ]]; then
  sudo -n setfacl -m "u:$(id -un):rw" /dev/kvm
fi
emulator -accel-check
echo no | avdmanager create avd --name vayad-test --device pixel_6 --package "${ANDROID_EMULATOR_PACKAGE:?}"
adb start-server
emulator -avd vayad-test -port 5554 -no-boot-anim -no-window -no-audio -no-snapshot \
  -gpu swiftshader -no-metrics >"$RUNNER_TEMP/emulator.log" 2>&1 &
pid=$!
trap 'kill "$pid" 2>/dev/null || true' EXIT
export ANDROID_SERIAL=emulator-5554
timeout 150s adb wait-for-device || { tail -n 40 "$RUNNER_TEMP/emulator.log"; exit 1; }
timeout 200s bash -c 'until [[ "$(adb shell getprop sys.boot_completed | tr -d "\r")" == 1 ]]; do sleep 2; done'
adb shell input keyevent KEYCODE_WAKEUP
adb shell wm dismiss-keyguard
adb shell svc wifi disable
adb shell svc data disable
adb install -t artifacts/android/Vayad-debug.apk
adb shell am start -W -n com.nasrinai.vayad.debug/com.nasrinai.vayad.MainActivity
# The offline welcome can open sign-in and read-only previews only.
for attempt in {1..12}; do
  if timeout 12s adb shell uiautomator dump /sdcard/vayad.xml >/dev/null &&
     adb exec-out cat /sdcard/vayad.xml > "$RUNNER_TEMP/window.xml" &&
     grep -q 'Sign in to create an invoice' "$RUNNER_TEMP/window.xml" &&
     grep -q 'Browse templates' "$RUNNER_TEMP/window.xml" &&
     ! grep -q 'Create an invoice' "$RUNNER_TEMP/window.xml" &&
     grep -q 'Sign in' "$RUNNER_TEMP/window.xml"; then
    adb exec-out screencap -p > artifacts/android/android-welcome.png
    test -s artifacts/android/android-welcome.png
    echo "$ANDROID_EMULATOR_PACKAGE emulator, sign-in required and read-only template entry visible offline" >> artifacts/android/toolchain.txt
    exit 0
  fi
  sleep 1
done
echo 'Vayad did not expose its public sign-in and read-only template controls on the emulator.' >&2
exit 1
