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
    "InvoiceScreensTests/testTheListOfInvoices": (
        "invoice-list-dark", "invoice-list-large", "invoice-list-small", "invoice-list-free-new", "invoice-list-free-dark", "invoice-list-free", "invoice-list"),
    "InvoiceScreensTests/testTheEditorAndItsPages": (
        "invoice-editor-new", "invoice-editor-dark", "invoice-editor", "invoice-line", "invoice-import-review", "invoice-import",
        "invoice-client", "invoice-sender",
        "invoice-number-used-dark", "invoice-number", "invoice-title-dark", "invoice-title", "invoice-large-text"),
    "InvoiceScreensTests/testTheReview": ("invoice-review-dark", "invoice-review-free", "invoice-review-small", "invoice-review"),
    "InvoiceScreensTests/testSendingTheInvoice": (
        "invoice-send-dark", "invoice-send-large", "invoice-send-message-dark", "invoice-send-message", "invoice-send-ask", "invoice-send-phone-dark",
        "invoice-send-pdf", "invoice-send-reminders", "invoice-send"),
    "InvoiceScreensTests/testThePaymentMethods": (
        "invoice-payments-dark", "invoice-payments-free", "invoice-payments", "invoice-payment-new", "invoice-payment-edit"),
    "InvoiceScreensTests/testTheTemplates": (
        "invoice-templates-dark", "invoice-templates-locked", "invoice-templates-all", "invoice-templates", "invoice-design",
        "invoice-customise-text", "invoice-customise-side", "invoice-customise"),
    "WorkScreensTests/testHomeScreens": (
        "work-home-dark", "work-home-large", "work-home-new", "work-home-free-dark", "work-home", "work-owed"),
    "WorkScreensTests/testLongContentOnASmallPhone": ("work-long-home-large", "work-long-home", "work-long-notices", "work-long-owed-large"),
    "WorkScreensTests/testSheetsOnASmallPhone": (
        "work-small-start-side", "work-small-start", "work-small-step", "work-small-client", "work-small-payment-side", "work-small-codes",
        "work-small-zones", "work-small-message"),
    "WorkScreensTests/testClientScreens": (
        "work-clients-dark", "work-clients-new", "work-clients", "work-client-dark", "work-client-large", "work-client-settings",
        "work-client-design", "work-client", "work-payment-dark"),
    "WorkScreensTests/testAutomationScreens": (
        "work-automation-dark", "work-automation-large", "work-automation-small", "work-automation-wide", "work-automation-free", "work-automation",
        "work-plan-clients-dark", "work-plan-clients", "work-plan-step", "work-plan-flows-dark", "work-plan-review", "work-plan-test-dark",
        "work-reminders-start-dark", "work-reminders-start-large", "work-reminders-start"),
    "WorkScreensTests/testMessageScreens": (
        "work-messages-dark", "work-messages-large", "work-messages", "work-reminders-change-dark", "work-message-plan",
        "work-reminder-form-dark", "work-reminder-form", "work-reminder-line"),
    "WorkScreensTests/testRoutineScreens": (
        "work-recurring-dark", "work-recurring", "work-history-new-dark", "work-history",
        "work-follow-ups-dark", "work-follow-ups", "work-follow-up"),
    "SettingsScreensTests/testTheIndexAndTheAccount": (
        "settings-index-dark", "settings-index-large", "settings-index", "settings-account-dark", "settings-account", "settings-profile"),
    "SettingsScreensTests/testAddingAnAccount": (
        "settings-account-free", "settings-add-account-dark", "settings-add-account-large", "settings-add-account"),
    "SettingsScreensTests/testTheBusinessAndItsTerms": (
        "settings-business-dark", "settings-business-large", "settings-business", "settings-wording", "settings-terms-dark", "settings-terms",
        "settings-consent", "settings-country"),
    "SettingsScreensTests/testSetupOfABusinessAndOfOnePerson": ("settings-setup-business-dark", "settings-setup-business"),
    "SettingsScreensTests/testSetupOnThisDevice": ("settings-setup-large", "settings-setup-side", "settings-setup"),
    "SettingsScreensTests/testSigningIn": (
        "settings-front-dark", "settings-front", "settings-signin-dark", "settings-signin-large", "settings-signin",
        "settings-code-dark", "settings-code-large", "settings-code-factor", "settings-code"),
    "SettingsScreensTests/testTheLockAndTheWidgets": (
        "settings-locked-dark", "settings-locked-large", "settings-locked", "settings-cover", "settings-widgets-dark", "settings-widgets"),
    "SettingsScreensTests/testHelpAndPolicies": (
        "settings-help-dark", "settings-help-large", "settings-help", "settings-policy-dark", "settings-policy-large", "settings-policy"),
    "SettingsScreensTests/testRequestsAboutTheOwnData": ("settings-requests", "settings-deletion-asked"),
    "SettingsScreensTests/testAskingForDeletion": ("settings-deletion-dark", "settings-deletion-large", "settings-deletion"),
    "SettingsScreensTests/testScheduledDeletion": (
        "settings-recovery-dark", "settings-recovery-large", "settings-recovery-small", "settings-recovery"),
    "SettingsScreensTests/testOtherRecoveryStates": (
        "settings-recovery-verify", "settings-recovery-processing", "settings-recovery-offline"),
    "SettingsScreensTests/testAfterSchedulingDeletion": ("settings-recovery-scheduled",),
    "SettingsScreensTests/testABusinessOnThisDeviceOnly": ("settings-business-free",),
    "SettingsScreensTests/testTheStoreOptions": (
        "settings-store-prices", "settings-store-large", "settings-store-restore", "settings-store-test"),
    "SettingsScreensTests/testThePagesOfSettings": (
        "settings-appearance-dark", "settings-appearance-small", "settings-appearance", "settings-defaults",
        "settings-automation", "settings-region", "settings-lock", "settings-devices",
        "settings-privacy", "settings-data", "settings-support-dark", "settings-support", "settings-plans-dark", "settings-plans-large", "settings-plans"),
    "ShellScreensTests/testTheHeader": (
        "shell-header-night-dark", "shell-header-scrolled", "shell-header-large", "shell-header-free", "shell-header"),
    "ShellScreensTests/testTheSearch": (
        "shell-search-found-dark", "shell-search-found", "shell-search-none", "shell-search-large", "shell-search-side", "shell-search"),
    "ShellScreensTests/testAries": (
        "shell-chat-start-side", "shell-chat-start", "shell-chat-asks-large", "shell-chat-asks", "shell-chat-answer-dark", "shell-chat-answer-large", "shell-chat-answer",
        "shell-chat-terms", "shell-chat-looks", "shell-chat-designs-dark", "shell-chat-designs-huge", "shell-chat-designs", "shell-chat-history"),
    "ShellScreensTests/testTheNotifications": (
        "shell-notices-dark", "shell-notices-large", "shell-notices-settings", "shell-notices-off", "shell-notices-failed", "shell-notices"),
    "ShellScreensTests/testWeatherOnHome": ("shell-weather-rain", "shell-weather-snow-dark", "shell-weather-still"),
    "ShellScreensTests/testTheTabs": ("shell-tabs-dark", "shell-tabs-free", "shell-tabs"),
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
