"""Package the existing Vite build with the Vayad brand and browser content policy."""
from __future__ import annotations

import json
import shutil
from html import escape
from pathlib import Path

ANDROID = Path(__file__).resolve().parents[1]
REPO = ANDROID.parents[1]


def native_viewport(html: str) -> str:
    # Capacitor 9 applies system bars, cutouts and keyboard insets to the WebView
    # unless the document explicitly opts into drawing underneath those controls.
    if html.count("viewport-fit=cover") != 1:
        raise SystemExit("Expected a single full-bleed viewport in the web document.")
    return html.replace("viewport-fit=cover", "viewport-fit=contain, minimum-scale=1, maximum-scale=1, user-scalable=no")


def main() -> None:
    package = ANDROID / "www"
    if package.exists():
        shutil.rmtree(package)
    shutil.copytree(REPO / "dist", package)
    vercel = json.loads((REPO / "vercel.json").read_text())
    candidates = [
        header["value"] for entry in vercel["headers"] if entry["source"] == "/(.*)"
        for header in entry["headers"] if header["key"].lower() == "content-security-policy"
    ]
    if len(candidates) != 1:
        raise SystemExit("The Vayad web release must declare one base content security policy.")
    policy = "; ".join(
        directive.strip() for directive in candidates[0].split(";")
        if directive.strip() and not directive.strip().startswith("frame-ancestors ")
    )
    index = package / "index.html"
    html = native_viewport(index.read_text())
    if html.count("<head>") != 1:
        raise SystemExit("The packaged Vayad application requires one HTML head.")
    index.write_text(html.replace(
        "<head>", f'<head><meta name="vayad-android" content="1"><meta http-equiv="Content-Security-Policy" content="{escape(policy, quote=True)}">', 1,
    ))
    # Keep reference documents script-free. A separate policy avoids loading
    # the app runtime or injecting authentication into an offline reader.
    for slug in ("privacy", "terms", "retention", "support", "delete-account"):
        page = package / slug / "index.html"
        body = native_viewport(page.read_text())
        if body.count("<head>") != 1 or "<script" in body.lower():
            raise SystemExit(f"Invalid standalone document: {slug}")
        notice = "default-src 'none'; img-src 'self'; style-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'"
        page.write_text(body.replace(
            "<head>", f'<head><meta http-equiv="Content-Security-Policy" content="{escape(notice, quote=True)}">', 1,
        ))


if __name__ == "__main__":
    main()
