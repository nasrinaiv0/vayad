# shellcheck shell=bash
# Sourced by emulator-smoke.sh from the repository root.

# Print a screen's target once two fresh dumps in a row agree on it. A tap sent
# while a screen is still arriving can land as a long press on a slow emulator.
wait_for_screen() {
  local screen=$1 attempt dump target previous=""
  for attempt in {1..12}; do
    # A null accessibility root can report success without writing the file.
    dump="/sdcard/vayad-$screen-$attempt.xml"
    if timeout 12s adb shell uiautomator dump "$dump" >/dev/null &&
       adb exec-out cat "$dump" > "$RUNNER_TEMP/window.xml" &&
       target=$(python3 apps/android/scripts/public_controls.py "$RUNNER_TEMP/window.xml" "$screen"); then
      if [[ "$target" == "$previous" ]]; then
        printf '%s\n' "$target"
        return 0
      fi
      previous=$target
    else
      previous=""
    fi
    sleep 1
  done
  echo "Vayad could not verify the offline $screen screen." >&2
  return 1
}
