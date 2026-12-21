"""Select only visible Vayad controls in a disposable Android UI dump."""
from __future__ import annotations

import re
import sys
from xml.etree import ElementTree


def main() -> None:
    hierarchy = ElementTree.parse(sys.argv[1])
    screen = sys.argv[2]
    labels = set()
    actions = {}
    for node in hierarchy.iter("node"):
        if node.get("package") != "com.nasrinai.vayad.debug":
            continue
        for field in ("text", "content-desc"):
            label = " ".join(node.get(field, "").split())
            if not label:
                continue
            labels.add(label)
            if node.get("clickable") != "true" or node.get("enabled") != "true":
                continue
            match = re.fullmatch(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]", node.get("bounds", ""))
            if match:
                x, y, right, bottom = map(int, match.groups())
                if x < right and y < bottom:
                    actions[label] = ((x + right) // 2, (y + bottom) // 2)

    if actions.keys() & {"New invoice", "Create an invoice", "Review & finalize", "Add line item"}:
        raise SystemExit(1)
    if screen == "welcome" and "Sign in" in actions and "Browse templates" in actions and any(
        "Sign in to create an invoice" in label for label in labels
    ):
        print(*actions["Browse templates"])
    elif screen == "templates" and "Sign in" in actions and any(
        "Preview any design" in label for label in labels
    ) and any("Standard" in label for label in labels):
        print(*actions["Sign in"])
    elif screen == "signin" and "Sign in to Vayad" in labels and "Email me a sign-in code" in actions and not (
        labels & {"Continue with Apple", "Continue with Google"}
    ):
        # Stop at the account gate. Never type an address or trigger a provider.
        print("ready")
    else:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
