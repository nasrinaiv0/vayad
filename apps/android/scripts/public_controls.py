"""Select only visible Vayad controls in a disposable Android UI dump."""
from __future__ import annotations

import re
import sys
from xml.etree import ElementTree

PACKAGE = "com.nasrinai.vayad.debug"
EMAIL = "Email me a sign-in code"
PASSWORD = "Use a password"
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
            if screen == "film" and node.get("package") in {"android", "com.android.systemui"} and "Viewing full screen" in names(node):
                raise SystemExit("Android is covering the introduction with its immersive mode prompt.")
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

    if labels & (EDITOR | {"Guest", "Continue as guest", "Tester", "Browse templates"}):
        raise SystemExit("Unexpected editor control on a public screen.")
    if screen == "film":
        # Android WebView can flatten a named section and list. A single progress
        # indicator names the film and its scene together, sometimes with a percentage.
        progress = any(re.search(r"\bVayad introduction, scene [1-5] of 5\b", label) for label in labels)
        old_controls = bool(labels & {"Skip", "Play with sound", "Without sound", "Next", "Get started", "Pause", "Sign in"})
        if not progress or old_controls:
            # Never print the contents of a UI dump.
            print("Introduction flags:", "progress=", progress, "unexpected=", old_controls,
                  "region=", any("Introduction to Vayad" in label for label in labels),
                  "hint=", any("Swipe up to skip" in label for label in labels), file=sys.stderr)
            raise SystemExit(1)
        print("playing")
    elif screen == "welcome" and "Sign in" in actions and "Browse templates" not in labels:
        print(*actions["Sign in"])
    elif screen == "signin" and "Sign in to Vayad" in labels and PASSWORD not in labels and {EMAIL, *PROVIDERS} <= actions.keys():
        # Stop at the account gate. Never type an address or trigger a provider.
        print("ready")
    else:
        # Only allow-listed flags go to CI, never raw accessibility text.
        print("Public screen flags:",
              "gallery=", "Templates" in labels, "heading=", "Sign in to Vayad" in labels,
              "email=", EMAIL in labels, "action=", EMAIL in actions, "password_option=", PASSWORD in actions,
              "provider=", bool(labels & PROVIDERS),
              "unavailable=", any("Sign-in is unavailable" in label for label in labels),
              "storage=", "Reset saved sign-in" in labels, file=sys.stderr)
        raise SystemExit(1)


if __name__ == "__main__":
    main()
