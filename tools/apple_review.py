"""Read-only verification of public review links and saved Apple localizations.

python3 -m tools.apple_review --public
python3 -m tools.apple_review --version 0.1.0 [--info-id APP_INFO_ID]

The first command needs no key. The second uses the existing App Store Connect
environment. Neither command edits store metadata, selects a build or submits it.
"""
from __future__ import annotations

import argparse
import json
import re
import time
import urllib.error
import urllib.request
from typing import Any

from tools import app_release, store_check

PAGES = {
    store_check.APPLE_EULA: "Licensed Application End User License Agreement",
    store_check.PRIVACY: "Privacy Policy",
    store_check.SERVICE_TERMS: "Terms of Service",
    store_check.SUPPORT: "Vayad support",
    "https://vayad.nasrinai.com/delete-account": "Delete your Vayad account",
}


class ReviewError(Exception):
    """A missing or ambiguous result must never count as verified."""


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args: Any, **kwargs: Any) -> None:
        raise ReviewError("Unexpected HTTP redirect")


def fetch(url: str, bearer: str | None = None) -> bytes:
    headers = {"User-Agent": "Vayad-release-check", "Accept": "application/json" if bearer else "text/html"}
    if bearer is not None:
        if not bearer or not url.startswith(app_release.API):
            raise ReviewError("Invalid Apple destination")
        headers["Authorization"] = "Bearer " + bearer
    elif url not in PAGES:
        raise ReviewError("Unknown public page")
    request = urllib.request.Request(url, headers=headers, method="GET")
    try:
        with urllib.request.build_opener(NoRedirect).open(request, timeout=20) as response:
            data: bytes = response.read(2_000_001)
            if response.status != 200 or not data or len(data) > 2_000_000:
                raise ReviewError("Missing or unexpected response")
            return data
    except urllib.error.HTTPError as error:
        error.close()
        raise ReviewError(f"HTTP {error.code}") from None
    except OSError:
        raise ReviewError("Connection failed") from None


def public_pages() -> list[str]:
    issues = []
    for url, title in PAGES.items():
        try:
            html = fetch(url).decode("utf-8", errors="replace")
            headings = re.findall(r"<(?:title|h1)\b[^>]*>(.*?)</(?:title|h1)>", html, re.IGNORECASE | re.DOTALL)
            if not any(title.casefold() in heading.casefold() for heading in headings):
                issues.append(f"{url} did not display {title}")
        except ReviewError as error:
            issues.append(f"{url} {error}")
    return issues


def read(path: str, bearer: str) -> dict[str, Any]:
    try:
        value = json.loads(fetch(app_release.API + path, bearer))
        if isinstance(value, dict):
            return value
    except ValueError:
        pass
    raise ReviewError("Unexpected App Store Connect result")


def metadata(version: str, token: str, info_id: str | None = None) -> tuple[list[str], list[str]]:
    if not re.fullmatch(r"[0-9]+(?:\.[0-9]+){0,2}", version):
        raise ReviewError("Use the iOS version number from App Store Connect")

    def rows(path: str) -> list[dict[str, Any]]:
        page = read(path + ("&" if "?" in path else "?") + "limit=200", token)
        # Apple supports fewer than 200 locales. Never report success on partial results.
        data = page.get("data")
        if not data or not isinstance(data, list) or (page.get("links") or {}).get("next"):
            raise ReviewError("App Store Connect results are missing or incomplete")
        if any(not isinstance(item, dict) or not isinstance(item.get("attributes"), dict)
               or not isinstance(item.get("id"), str)
               or not re.fullmatch(r"[A-Za-z0-9._-]+", item["id"]) for item in data):
            raise ReviewError("Invalid Apple resource")
        return data

    def one(items: list[dict[str, Any]], label: str) -> str:
        if len(items) != 1:
            raise ReviewError(f"Expected one matching {label}")
        return str(items[0]["id"])

    bundle = app_release.BUNDLE
    apps = rows(f"apps?filter[bundleId]={bundle}&fields[apps]=bundleId")
    app = one([r for r in apps if r["attributes"].get("bundleId") == bundle], "Vayad app")
    versions = rows(f"apps/{app}/appStoreVersions?filter[platform]=IOS&filter[versionString]={version}")
    selected = one([r for r in versions if r["attributes"].get("platform") == "IOS"
                    and r["attributes"].get("versionString") == version], "iOS version")
    info = rows(f"apps/{app}/appInfos")
    if len(info) > 1 and not info_id:
        ids = ", ".join(r["id"] for r in info)
        raise ReviewError(f"Select the app information for this submission with --info-id from {ids}")
    chosen = one([r for r in info if not info_id or r["id"] == info_id], "app information record")

    def languages(path: str) -> dict[str, dict[str, Any]]:
        result: dict[str, dict[str, Any]] = {}
        for record in rows(path):
            attrs = record["attributes"]
            lang = attrs.get("locale")
            if not isinstance(lang, str) or not re.fullmatch(r"[a-zA-Z0-9-]+", lang) or lang in result:
                raise ReviewError("Invalid or duplicate Apple locale")
            result[lang] = attrs
        return result

    localized = languages(f"appStoreVersions/{selected}/appStoreVersionLocalizations")
    details = languages(f"appInfos/{chosen}/appInfoLocalizations")
    errors = []
    for lang in sorted(localized.keys() | details.keys()):
        attributes = localized.get(lang, {})
        description = attributes.get("description")
        if not isinstance(description, str) or not description.strip() or len(description) > 4000:
            errors.append(f"{lang} needs a description of up to 4,000 characters")
        else:
            errors.extend(f"{lang} {issue}" for issue in store_check.apple_links(description))
        if attributes.get("supportUrl") != store_check.SUPPORT:
            errors.append(f"{lang} check the Support URL")
        if details.get(lang, {}).get("privacyPolicyUrl") != store_check.PRIVACY:
            errors.append(f"{lang} check the Privacy Policy URL")
    return sorted(localized), errors


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--public", action="store_true", help="Local copy and public links only")
    mode.add_argument("--version", help="Check the saved iOS version in App Store Connect too")
    parser.add_argument("--info-id", help="Select the candidate when more than one App Info exists")
    args = parser.parse_args()
    if args.info_id and not args.version:
        parser.error("--info-id requires --version")
    problems = store_check.apple_descriptions() + public_pages()
    if args.version:
        keys = app_release.keys(app_release.APPLE)
        if not keys:
            raise SystemExit("Cannot verify Apple localizations without App Store Connect access")
        try:
            languages, errors = metadata(args.version, app_release.token(keys, int(time.time())), args.info_id)
        except ReviewError as error:
            raise SystemExit(str(error)) from None
        problems.extend(errors)
        print("Checked iOS", args.version, "in", ", ".join(languages))
    if problems:
        raise SystemExit("\n".join(problems))
    print("Description and public links passed." if args.version else
          "Local descriptions and public links passed. Saved App Store Connect fields remain unchecked.")


if __name__ == "__main__":
    main()
