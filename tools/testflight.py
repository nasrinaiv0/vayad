"""Read the processing result for exactly the iOS build delivered by this run.

This command only reads App Store Connect. Retrying it never signs or uploads a build.
"""

from __future__ import annotations

import os
import re
import time
from urllib.parse import urlencode

from tools import app_release

WAIT = 30
RECHECK = "Check this build in App Store Connect and retry only the processing job."


def _related(response: app_release.Json, build: app_release.Json, name: str, kind: str) -> app_release.Json:
    ref = build["relationships"][name]["data"]
    matches: list[app_release.Json] = [
        row for row in response["included"]
        if row["type"] == kind == ref["type"] and row["id"] == ref["id"]
    ]
    if len(matches) != 1:
        raise ValueError("Missing or ambiguous relationship")
    return matches[0]


def _processed(response: app_release.Json, app: str, version: str, number: str) -> bool:
    """A successful transport is not an Apple processing result. Check both relationships."""
    try:
        if response["data"] == []:
            return False
        matches = []
        for build in response["data"]:
            info = build["attributes"]
            # Apple's filters can also match a longer identifier or version.
            if build["type"] != "builds" or info["version"] != number:
                continue
            if info["processingState"] == "PROCESSING":
                return False
            owner = _related(response, build, "app", "apps")
            train = _related(response, build, "preReleaseVersion", "preReleaseVersions")["attributes"]
            if (owner["id"] == app and owner["attributes"]["bundleId"] == app_release.BUNDLE
                    and train["platform"] == "IOS" and train["version"] == version):
                matches.append(info)
        if len(matches) != 1:
            raise ValueError("Missing or ambiguous build")
        status = matches[0]["processingState"]
        if status in ("INVALID", "FAILED"):
            raise SystemExit(f"Apple reported {status} for Vayad {version} build {number}. Review the processing errors.")
        if status != "VALID" or matches[0]["expired"] is not False:
            raise SystemExit(f"Apple did not return a valid, unexpired Vayad {version} build {number}. {RECHECK}")
        return True
    except (KeyError, TypeError, ValueError):
        raise SystemExit(f"Could not identify one matching Vayad {version} build {number}. {RECHECK}") from None


def confirm(app: str, version: str, number: str, attempts: int = 30) -> None:
    if not (re.fullmatch(r"[1-9][0-9]*", app) and re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", version)
            and re.fullmatch(r"[1-9][0-9]*\.[1-9][0-9]*", number)):
        raise SystemExit("Missing or malformed numeric app ID, version or TestFlight build number.")
    keys = app_release.keys(app_release.APPLE)
    if not keys:
        raise SystemExit("The App Store Connect key is required to verify processing.")
    query = urlencode({
        "filter[app]": app, "filter[version]": number, "filter[preReleaseVersion.version]": version,
        "filter[preReleaseVersion.platform]": "IOS", "include": "app,preReleaseVersion",
        "fields[apps]": "bundleId", "fields[preReleaseVersions]": "platform,version",
        "fields[builds]": "version,processingState,expired,app,preReleaseVersion",
        "limit": "200",
    })
    for attempt in range(attempts):
        if attempt:
            time.sleep(WAIT)
        try:
            response = app_release.ask("builds?" + query, app_release.token(keys, int(time.time())))
        except (app_release.Unreachable, app_release.Refused) as error:
            if isinstance(error, app_release.Refused) and error.status != 429 and error.status < 500:
                raise
            print("App Store Connect temporarily unavailable. Waiting before checking again.")
            continue
        if _processed(response, app, version, number):
            text = f"Apple finished processing Vayad {version} for iOS, build {number} (VALID)."
            print(text)
            if summary := os.environ.get("GITHUB_STEP_SUMMARY"):
                with open(summary, "a", encoding="utf-8") as notes:
                    notes.write(text + " Confirm tester access and any export questions in TestFlight.\n")
            return
        print(f"Waiting for Apple to finish processing {version} build {number} ({attempt + 1}/{attempts}).", flush=True)
    raise SystemExit(f"Apple processing for {version} build {number} remains unconfirmed. {RECHECK}")


if __name__ == "__main__":
    confirm(os.environ.get("APPLE_APP_ID", ""), os.environ.get("VERSION", ""), os.environ.get("BUILD", ""))
