#!/usr/bin/env python3
"""Build the third-party notices for the shipped apps from real licence files.

Standard library only. Output is sorted and has no timestamps, so the same inputs give the same bytes.
Every input is a path argument. A missing file or an unrecognised licence stops the run.

  python3 make_notices.py --lock package-lock.json --modules node_modules \
    --unicode contracts/markets/LICENSE-UNICODE.txt \
    --noto contracts/templates/fonts/OFL-NotoSans.txt \
    --capacitor-licence apps/android/node_modules/@capacitor/android/LICENSE \
    --capacitor-lock apps/android/package-lock.json \
    --gradle-variables apps/android/android/variables.gradle \
    --capacitor-gradle apps/android/node_modules/@capacitor/android/capacitor/build.gradle \
    --apache LICENSE-APACHE-2.0.txt --cordova-notice CORDOVA-NOTICE.txt \
    --lgpl LGPL-2.1.txt --out third-party-notices.md
"""
import argparse
import json
import re
import sys
from pathlib import Path

# In the lock file as production, but type declarations only: no code reaches a user.
TYPES_ONLY = {"@types/react", "csstype"}
# Build tools that write a small amount of their own code into the bundle.
INJECTED = ("rolldown", "vite")
# Offered under a choice of licences. Vayad takes the one named here and ships its own file.
CHOSEN = {"(MIT OR Apache-2.0)": ("MIT", "LICENSE-MIT")}
COPYRIGHT = re.compile(r"^\s*(copyright\b.*(\d{4}|\(c\)|©).*|copyright \(c\) .*|© .*)$", re.I)
FENCE = "`" * 4


def fail(message):
    sys.exit("make_notices: " + message)


def read(path):
    if not path.is_file():
        fail(f"missing file: {path}")
    return path.read_text(encoding="utf-8").replace("\r\n", "\n").strip("\n")


def licence_file(folder):
    found = sorted(p for p in folder.iterdir() if re.match(r"(licen[cs]e|copying)(\.|$)", p.name, re.I))
    if len(found) != 1:
        fail(f"expected one licence file in {folder}, found {len(found)}")
    return found[0]


def core_text(name, text):
    """Vite and Rolldown append the licences of their own build-time dependencies. Keep the core licence."""
    if name == "vite":
        text = text.split("# Licenses of bundled dependencies")[0].split("Vite is released under the MIT license:")[-1]
    if name == "rolldown":
        text = text.split("end of terms and conditions")[0]
    return text.strip("\n")


def split(text):
    """Return (copyright lines, licence text without them or its title)."""
    lines = text.split("\n")
    owners = [" ".join(line.split()) for line in lines if COPYRIGHT.match(line)]
    kept = [line.rstrip() for line in lines if not COPYRIGHT.match(line)]
    body = "\n".join(kept).strip("\n")
    body = re.sub(r"\A\s*(#+\s*)?\(?(the )?(mit|isc) licen[cs]e\)?( \(mit\))?\s*\n", "", body, flags=re.I)
    return owners, re.sub(r"\n{3,}", "\n\n", body).strip("\n")


def same(text):
    return " ".join(text.replace("“", '"').replace("”", '"').split()).casefold()


def quote(text):
    if FENCE in text:
        fail("licence text contains the fence")
    return f"{FENCE}text\n{text}\n{FENCE}\n"


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    for name in ("lock", "modules", "unicode", "noto", "capacitor-licence", "capacitor-lock",
                 "gradle-variables", "capacitor-gradle", "apache", "cordova-notice", "lgpl", "out"):
        ap.add_argument("--" + name, type=Path, required=True)
    a = ap.parse_args()

    groups = {}      # licence id -> list of (body, [(component, copyright lines)])
    verbatim = []    # components whose own file already mixes licences

    def add(licence, component, owners, body):
        if not owners and licence != "0BSD":
            fail(f"no copyright line found for {component}")
        for known, members in groups.setdefault(licence, []):
            if same(known) == same(body):
                members.append((component, owners))
                return
        groups[licence].append((body, [(component, owners)]))

    packages = json.loads(read(a.lock))["packages"]
    names = []
    for key, meta in packages.items():
        name = key.rpartition("node_modules/")[2]
        if key and name not in TYPES_ONLY and (not meta.get("dev") or key in {"node_modules/" + n for n in INJECTED}):
            names.append((name, key, meta))
    for name, key, meta in sorted(names):
        folder = a.modules / key.removeprefix("node_modules/")
        installed = json.loads(read(folder / "package.json"))
        if installed["version"] != meta["version"]:
            fail(f"{name}: installed {installed['version']}, locked {meta['version']}")
        component = f"{name} {meta['version']}"
        offered = meta.get("license") or fail(f"{name}: no licence in the lock file")
        licence, own_file = CHOSEN.get(offered, (offered, None))
        text = core_text(name, read(folder / own_file if own_file else licence_file(folder)))
        if licence == "OFL-1.1":
            head, mark, tail = text.partition("PREAMBLE")
            if not mark:
                fail(f"{name}: unexpected OFL text")
            owners = [" ".join(l.split()) for l in head.split("\n") if COPYRIGHT.match(l)]
            add(licence, component, owners, "SIL OPEN FONT LICENSE Version 1.1 - 26 February 2007\n\n" + mark + tail)
        elif licence in ("MIT", "0BSD"):
            add(licence, component, *split(text))
        elif licence == "ISC" and "MIT License" in text:
            verbatim.append((component, "ISC and MIT", text))
        elif licence == "ISC":
            add(licence, component, *split(text))
        else:
            fail(f"{name}: licence {licence} needs a decision before it ships")

    noto = read(a.noto)
    head, mark, tail = noto.partition("PREAMBLE")
    owners = [" ".join(l.split()) for l in head.split("\n") if COPYRIGHT.match(l)]
    add("OFL-1.1", "Noto Sans Regular (embedded in downloaded PDF files)", owners,
        "SIL OPEN FONT LICENSE Version 1.1 - 26 February 2007\n\n" + mark + tail)

    cap = json.loads(read(a.capacitor_lock))["packages"]
    owners, body = split(read(a.capacitor_licence))
    for name in ("@capacitor/android", "@capacitor/core"):
        add("MIT", f"{name} {cap['node_modules/' + name]['version']} (Android app)", owners, body)

    gradle = dict(re.findall(r"(\w+Version)\s*=\s*'([^']+)'", read(a.gradle_variables)))
    # The project may leave a library at Capacitor's own default version.
    defaults = dict(re.findall(r"(\w+Version) = .*: '([^']+)'", read(a.capacitor_gradle)))
    gradle = {**defaults, **gradle}
    androidx = sorted({
        "androidx.activity": "androidxActivityVersion", "androidx.appcompat": "androidxAppCompatVersion",
        "androidx.coordinatorlayout": "androidxCoordinatorLayoutVersion", "androidx.core": "androidxCoreVersion",
        "androidx.core:core-splashscreen": "coreSplashScreenVersion", "androidx.fragment": "androidxFragmentVersion",
        "androidx.webkit": "androidxWebkitVersion", "androidx.window": "androidxWindowVersion",
        "androidx.window:window-java": "androidxWindowVersion"}.items())

    out = ["# Third-party notices", "",
           "Vayad includes the components below. Each one stays under its own licence, "
           "and the full text of every licence is included.", ""]
    titles = {"MIT": "MIT License", "OFL-1.1": "SIL Open Font License 1.1", "0BSD": "BSD Zero Clause License",
              "ISC": "ISC License"}
    for licence in sorted(groups):
        for number, (body, members) in enumerate(groups[licence], 1):
            title = titles[licence] + (f", wording {number}" if len(groups[licence]) > 1 else "")
            out += ["## " + title, ""]
            for component, owners in sorted(members):
                out.append(f"- **{component}**")
                out += [f"  - {o}" for o in owners]
            out += ["", quote(body)]
    for component, licence, text in sorted(verbatim):
        out += [f"## {component} ({licence})", "", quote(text)]
    out += ["## Apache License 2.0 (Android app)", ""]
    out += [f"- **{name} {gradle[key]}**" for name, key in androidx]
    out += [f"- **Apache Cordova Android framework {gradle['cordovaAndroidVersion']}**", "",
            "Apache Cordova NOTICE file:", "", quote(read(a.cordova_notice)), quote(read(a.apache))]
    out += ["## Unicode CLDR 49.0.0 (country and language names)", "", quote(read(a.unicode))]
    out += ["## iso-codes 4.18.0 (country and language code lists), LGPL-2.1-or-later", "",
            "- © 2001-2008 Alastair McKinstry", "- © 2004-2016 Christian Perrier",
            "- © 2005-2024 Dr. Tobias Quathamer", "",
            "Vayad uses a selection of these code lists in its own file format. "
            "Source: https://salsa.debian.org/iso-codes-team/iso-codes", "", quote(read(a.lgpl))]
    out += ["## Weather data", "",
            "Based on data from [MET Norway](https://api.met.no/), used under "
            "[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Vayad turns the forecast into a simplified "
            "background. MET Norway does not endorse Vayad.", "",
            "## Trademarks", "",
            "Product names and logos shown for sign-in and email belong to their owners. "
            "They identify the service you choose and do not mean that the owner endorses Vayad.", ""]
    a.out.write_text("\n".join(out), encoding="utf-8")
    total = sum(len(m) for g in groups.values() for _, m in g) + len(verbatim)
    print(f"{total} components with a licence file, {len(androidx) + 1} Apache Android libraries, 2 data sets")


if __name__ == "__main__":
    main()
