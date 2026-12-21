"""Select one available iOS simulator matching the Xcode SDK on stdin."""
import json
import sys


def main() -> None:
    family, sdk = sys.argv[1:]
    devices = json.load(sys.stdin)["devices"]
    prefix = "com.apple.CoreSimulator.SimRuntime.iOS-" + sdk.replace(".", "-")
    # Some runtime IDs end with a device identifier (e.g. -iPhone19-1).
    # Prefer the standard runtime, then any model builds of the same SDK.
    candidates = [prefix] + sorted(key for key in devices if key.startswith(prefix + "-"))
    for key in candidates:
        for device in devices.get(key, []):
            if device["isAvailable"] and device["name"].startswith(family + " "):
                print(f'{device["name"]} on {key}', file=sys.stderr)
                print(device["udid"])
                return
    sys.exit(f"No available {family} simulator for iOS {sdk}")


if __name__ == "__main__":
    main()
