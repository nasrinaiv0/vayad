"""Print the newest simulator type whose name matches, and a runtime for this SDK. Reads `simctl list runtimes --json`."""
import json
import re
import sys


def choose(runtimes: list[dict], model: str, sdk: str) -> tuple[str, str]:
    for runtime in runtimes:
        if runtime.get("isAvailable") and runtime["version"].split(".")[:2] == sdk.split(".")[:2]:
            types = [kind for kind in runtime["supportedDeviceTypes"] if re.search(model, kind["name"])]
            if types:
                return types[-1]["identifier"], runtime["identifier"]
    raise SystemExit(f"No simulator matches {model} for iOS {sdk}")


if __name__ == "__main__":
    listing = json.load(sys.stdin)["runtimes"]
    names = sorted({kind["name"] for runtime in listing for kind in runtime.get("supportedDeviceTypes", [])})
    print("Simulator types:", ", ".join(names), file=sys.stderr)
    print(*choose(listing, sys.argv[1], sys.argv[2]))
