"""Select only visible Vayad controls in a disposable Android UI dump."""
from __future__ import annotations

import re
import sys
from xml.etree import ElementTree

PACKAGE = "com.nasrinai.vayad.debug"
EMAIL = "Email me a sign-in code"
PROVIDERS = {"Continue with Apple", "Continue with Google"}
EDITOR = {"New invoice", "Create an invoice", "Review & finalize", "Add line item"}


def names(node: ElementTree.Element) -> set[str]:
    return {" ".join(node.get(field, "").split()) for field in ("text", "content-desc")} - {""}


def main() -> None:
    try:
        hierarchy = ElementTree.parse(sys.argv[1])
    except (OSError, ElementTree.ParseError):
        # Some boots briefly have no accessibility root. Never reuse an old dump.
        raise SystemExit("No current Android UI hierarchy.") from None
    screen = sys.argv[2]
    labels = set()
    actions = {}
    for node in hierarchy.iter("node"):
        if node.get("package") != PACKAGE:
            continue
        target = names(node)
        labels.update(target)
        if node.get("clickable") != "true" or node.get("enabled") != "true":
            continue
        match = re.fullmatch(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]", node.get("bounds", ""))
        if not match:
            continue
        x, y, right, bottom = map(int, match.groups())
        if x >= right or y >= bottom:
            continue
        # WebView may expose a button's text as its only child. Never infer a
        # target from text elsewhere in the page, such as an explanatory label.
        if not target and node.get("class") == "android.widget.Button" and len(node) == 1:
            child = node[0]
            if child.get("package") == PACKAGE and child.get("enabled") == "true":
                target = names(child)
        for label in target:
            actions[label] = ((x + right) // 2, (y + bottom) // 2)

    if actions.keys() & EDITOR:
        raise SystemExit("Unexpected editor control on a public screen.")
    if screen == "film" and "Skip" in actions and "Play with sound" in actions:
        print(*actions["Skip"])
    elif screen in {"guest-entry", "welcome"} and {"Sign in", "Continue as guest", "Browse templates"} <= actions.keys():
        print(*actions["Continue as guest" if screen == "guest-entry" else "Browse templates"])
    elif screen == "guest-choice" and "Not now" in actions and "Guest access" in labels:
        print(*actions["Not now"])
    elif (screen == "guest" and "Guest invoice" in labels and "Close" in actions
          and all(any(field in label for label in labels) for field in ("Your name or business", "Client name"))
          and not labels & {"Download PDF", "Share", "Send"}):
        print("ready")
    elif screen == "templates" and "Sign in" in actions and any(
        "Preview any design" in label for label in labels
    ) and any("Standard" in label for label in labels) and "See all" in actions:
        print(*actions["Sign in"])
    elif screen == "signin" and "Sign in to Vayad" in labels and EMAIL in actions and not labels & PROVIDERS:
        # Stop at the account gate. Never type an address or trigger a provider.
        print("ready")
    else:
        # Only allow-listed flags go to CI, never raw accessibility text.
        print("Public screen flags:",
              "gallery=", "Templates" in labels, "heading=", "Sign in to Vayad" in labels,
              "email=", EMAIL in labels, "action=", EMAIL in actions, "provider=", bool(labels & PROVIDERS),
              "unavailable=", any("Sign-in is unavailable" in label for label in labels),
              "storage=", "Reset saved sign-in" in labels, file=sys.stderr)
        raise SystemExit(1)


if __name__ == "__main__":
    main()
