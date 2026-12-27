"""Replay synthetic Swift requests through the Python preview function, without a server or credentials.

From the repository root with Swift installed, run
    uv run --locked python -m tools.verify_apple_reminders
"""

import shutil
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

from services.api.automation import group_collection_rule
from services.api.main import SchedulePreviewRequest, preview_schedule

APPLE = Path(__file__).resolve().parents[1] / "apps" / "apple"
CORE = APPLE / "Vayad" / "Core"
# Everything a plan needs, and nothing that knows an account.
PLAN = (
    "Models", "Money", "JSONValue", "AutomationCondition", "AutomationRule", "AutomationForecast",
    "PlanDraft", "PlanChoices",
)


def verify(directory: Path) -> None:
    client = CORE / "APIClient.swift"
    extra: list[Path] = []
    if sys.platform == "linux":
        # Foundation splits URLSession into a separate module on Linux.
        source = client.read_text(encoding="utf-8")
        client = directory / client.name
        client.write_text("import FoundationNetworking\n" + source, encoding="utf-8")
        # It has no translations either, so every sentence is what the code says.
        words = directory / "Words.swift"
        words.write_text("extension String { init(localized words: String) { self = words } }\n", encoding="utf-8")
        extra.append(words)
    # The account branch uses the bundled currency catalog. Keep the probe
    # runnable on the original four-currency base and on the integrated app.
    references = CORE / "OfflineReferences.swift"
    resources: list[Path] = []
    if references.is_file():
        resources += [references, CORE / "PlatformWords.swift"]
        shutil.copyfile(APPLE.parents[1] / "contracts/markets/catalog.json", directory / "catalog.json")
    probe = directory / "reminder-check"
    subprocess.run(
        [
            "swiftc", "-swift-version", "5", "-j", "2", "-o", probe, client, *extra, *resources,
            *(CORE / f"{name}.swift" for name in PLAN),
            APPLE / "scripts" / "ReminderCheck.swift",
        ],
        check=True,
    )
    template = group_collection_rule().model_dump_json(by_alias=True) + "\n"
    requests = subprocess.run(
        [probe, "encode"], input=template, stdout=subprocess.PIPE, text=True, check=True
    ).stdout.splitlines()
    responses = [template]
    bodies = [SchedulePreviewRequest.model_validate_json(line) for line in requests]
    # The app may not lose or change any part of a plan it only read.
    if bodies[0].rule != group_collection_rule():
        raise SystemExit("The app changed the plan by reading and writing it.")
    for body in bodies:
        responses.append(preview_schedule(body).model_dump_json(by_alias=True) + "\n")
    subprocess.run([probe, "check"], input="".join(responses), text=True, check=True)


if __name__ == "__main__":
    with TemporaryDirectory(prefix="vayad-reminders-") as scratch:
        verify(Path(scratch))
