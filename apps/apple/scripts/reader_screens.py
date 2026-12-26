"""Extract only the named, account-free captures from an xcresult export."""

import json
import re
import shutil
import sys
from pathlib import Path

# The test that takes each picture. Anything else stays on the runner.
SCREENS = {
    "ReaderTests/testPublicDocumentsAndReturnToApp": ("privacy", "help"),
    "ChatScreensTests/testChatSheetScreens": ("chat-bar", "chat-empty", "chat-typing", "chat-talk", "chat-dark"),
    "PhoneScreensTests/testPhoneScreens": (
        "phone-owed", "phone-client", "phone-settings", "phone-widgets-dark", "phone-widgets", "phone-unlock"),
    "PhoneScreensTests/testNotificationScreens": (
        "phone-bell-seen-dark", "phone-bell", "phone-notices-clear", "phone-notices"),
    "PhoneScreensTests/testASentenceIsShownAsAnInvoiceToReview": ("phone-review", "phone-filled"),
    "InvoiceScreensTests/testTheListOfDrafts": ("invoice-list-dark", "invoice-list-free", "invoice-list"),
    "InvoiceScreensTests/testTheEditorAndItsPages": (
        "invoice-editor-new", "invoice-editor-dark", "invoice-editor", "invoice-line", "invoice-client", "invoice-sender", "invoice-large-text"),
    "InvoiceScreensTests/testTheReview": ("invoice-review-dark", "invoice-review-free", "invoice-review"),
    "InvoiceScreensTests/testThePaymentMethods": (
        "invoice-payments-dark", "invoice-payments-free", "invoice-payments", "invoice-payment-new", "invoice-payment-edit"),
    "InvoiceScreensTests/testTheTemplates": (
        "invoice-templates-dark", "invoice-templates-locked", "invoice-templates-all", "invoice-templates", "invoice-design",
        "invoice-customise-text", "invoice-customise"),
    "IntroScreensTests/testEverySceneHasItsPictureAndWords": ("intro-open", "intro-write", "intro-style", "intro-plan", "intro-share"),
}


def collect(folder: Path, device: str) -> None:
    if device not in ("iphone", "ipad"):
        raise ValueError("Invalid device family")
    tests = json.loads((folder / "manifest.json").read_text())
    found = set()
    for test in tests:
        identifier = test.get("testIdentifier", "")
        # Xcode adds "()" or a completion-handler suffix to the name.
        kinds = next((kinds for name, kinds in SCREENS.items() if identifier.startswith(name)), ())
        if not kinds:
            continue
        for attachment in test["attachments"]:
            name = attachment.get("suggestedHumanReadableName", "")
            match = re.match(rf"^vayad-({'|'.join(kinds)})(?:[_. -]|$)", name)
            if not match:
                continue
            kind = match[1]
            source = folder / attachment["exportedFileName"]
            if (source.resolve().parent != folder.resolve() or source.is_symlink()
                    or source.suffix.lower() != ".png" or kind in found):
                raise ValueError("Unexpected screenshot")
            with source.open("rb") as stream:
                if stream.read(8) != b"\x89PNG\r\n\x1a\n":
                    raise ValueError("Not a PNG screenshot")
            shutil.copyfile(source, folder.parent / f"{device}-{kind}.png")
            found.add(kind)
    if found != {kind for kinds in SCREENS.values() for kind in kinds}:
        raise ValueError("Missing named screenshots")


if __name__ == "__main__":
    collect(Path(sys.argv[1]), sys.argv[2])
