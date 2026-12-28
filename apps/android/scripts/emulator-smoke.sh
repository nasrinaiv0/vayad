#!/usr/bin/env bash
# Run only on a new, disposable GitHub-hosted Linux runner. Never select a physical device.
set -euo pipefail
[[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_ENVIRONMENT:-}" == github-hosted ]]
cd "$(dirname "${BASH_SOURCE[0]}")/../../.."
# Require the dedicated namespace even when this script is invoked on its own.
# A device radio setting cannot isolate the host-side virtual router.
[[ "$(ip -o link show | wc -l)" -eq 1 ]]
ip link show dev lo up | grep -q LOOPBACK
[[ -z "$(ip -4 route show default)" && -z "$(ip -6 route show default)" ]]
echo "Android emulator network verified: loopback only, no external routes" | tee -a artifacts/android/toolchain.txt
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
# Exercise the offline public path without ever sending an authentication request.
source apps/android/scripts/screens.sh

# The first start opens the introduction, which waits for a tap. Whatever is on screen is kept, also when a check fails.
trap 'adb exec-out screencap -p > artifacts/android/android-last.png || true; kill "$pid" 2>/dev/null || true' EXIT
skip=$(wait_for_screen film)
adb exec-out screencap -p > artifacts/android/android-introduction.png
test -s artifacts/android/android-introduction.png
read -r x y <<<"$skip"
adb shell input tap "$x" "$y"
guest=$(wait_for_screen guest-entry)
adb exec-out screencap -p > artifacts/android/android-welcome.png
test -s artifacts/android/android-welcome.png
read -r x y <<<"$guest"
adb shell input tap "$x" "$y"
skip_review=$(wait_for_screen guest-choice)
read -r x y <<<"$skip_review"
adb shell input tap "$x" "$y"
wait_for_screen guest >/dev/null
adb exec-out screencap -p > artifacts/android/android-guest.png
test -s artifacts/android/android-guest.png
adb shell input keyevent KEYCODE_BACK
browse=$(wait_for_screen welcome)
read -r x y <<<"$browse"
adb shell input tap "$x" "$y"
signin=$(wait_for_screen templates)
adb exec-out screencap -p > artifacts/android/android-templates.png
test -s artifacts/android/android-templates.png
read -r x y <<<"$signin"
adb shell input tap "$x" "$y"
# This disposable offline install never receives account data or key input.
# Preserve its final screen for visual review even if the account gate fails.
gate=0
wait_for_screen signin >/dev/null || gate=$?
adb exec-out screencap -p > artifacts/android/android-signin.png
test -s artifacts/android/android-signin.png
if ((gate)); then exit "$gate"; fi
# The phone's Back returns to the welcome page. Pressed again, it puts Vayad in the background, still running.
adb shell input keyevent KEYCODE_BACK
wait_for_screen welcome >/dev/null
adb shell input keyevent KEYCODE_BACK
timeout 30s bash -c 'until adb shell dumpsys activity activities | grep -F topResumedActivity= | grep -qvF com.nasrinai.vayad; do sleep 1; done'
adb shell pidof com.nasrinai.vayad.debug >/dev/null
echo "$ANDROID_EMULATOR_PACKAGE emulator, offline guest form and Back, read-only templates, sign-in and Back passed" >> artifacts/android/toolchain.txt
