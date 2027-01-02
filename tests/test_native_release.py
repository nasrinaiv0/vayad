"""Static native distribution checks. No SDK, signing or store access."""
import importlib.util
import json
import plistlib
import re
import subprocess
import sys
import tempfile
import unittest
from contextlib import redirect_stdout
from io import StringIO
from itertools import chain
from pathlib import Path
from xml.etree import ElementTree

APPS = Path(__file__).resolve().parents[1] / "apps"
ID = "com.nasrinai.vayad"


def swift_texts(source: str) -> list[str]:
    """Every text in Swift code. What stands in \\( ) is code again, so it becomes a mark and is read on its own."""
    texts: list[str] = []

    def text(at: int, hashes: str) -> int:
        end = ('"""' if source.startswith('"""', at) else '"')
        at += len(end)
        end, escape, words = end + hashes, "\\" + hashes, ""
        while not source.startswith(end, at):
            if source.startswith(escape + "(", at):
                at = code(at + len(escape) + 1, 1)
                words += "…"
            elif source.startswith(escape, at):
                at += len(escape) + 1
            else:
                words += source[at]
                at += 1
        texts.append(words)
        return at + len(end)

    def code(at: int, depth: int) -> int:
        while at < len(source):
            if source.startswith("//", at):
                at = source.find("\n", at) if "\n" in source[at:] else len(source)
            elif source.startswith("/*", at):
                at = source.index("*/", at) + 2
            elif found := re.compile(r'(#*)"').match(source, at):
                at = text(found.end(1), found.group(1))
            elif found := re.compile(r"(#+)/").match(source, at):  # A pattern, such as #/[0-9]+/#
                at = source.index("/" + found.group(1), found.end()) + 1 + len(found.group(1))
            else:
                depth += {"(": 1, ")": -1}.get(source[at], 0)
                at += 1
                if depth == 0:
                    return at
        return at

    code(0, len(source))
    return texts


class NativeReleaseTests(unittest.TestCase):
    def test_in_app_mark_has_two_folds_and_no_background(self):
        mark = (APPS / "apple/Vayad/Shared/VayadMark.swift").read_text()
        self.assertIn("Fold(dx: 13, dy: 10)", mark)
        self.assertIn("Fold(dx: 3, dy: 1)", mark)
        self.assertIn("209/255", mark)
        self.assertNotRegex(mark, r"Rectangle|\.background|var tile")
        self.assertNotIn("brand-tile", (APPS.parent / "index.html").read_text())

    def test_apple_welcome_cannot_start_a_draft(self):
        apple = APPS / "apple/Vayad"
        welcome = (apple / "Features/WelcomeView.swift").read_text()
        self.assertNotRegex(welcome, r'GuestWorkspace|GuestLine|EditorView\(|DraftStore\(|TextField\(')
        self.assertIn("Sign in to create an invoice", welcome)
        self.assertNotRegex(welcome, r"Browse templates|TemplatesView\(|previewingTemplates")
        templates = (apple / "Features/TemplatesView.swift").read_text()
        self.assertNotIn("temporary draft", templates)
        self.assertNotIn("signedOut", templates)
        self.assertIn("@Environment(DraftStore.self)", templates)
        self.assertIn("TemplatesView(", (apple / "RootView.swift").read_text())
        app = (apple / "VayadApp.swift").read_text()
        self.assertIn("if let grant = account.grant, let draft = account.draft", app)
        self.assertEqual(app.count("AccountGate {"), 2)
        self.assertFalse((apple / "Core/GuestEstimate.swift").exists())

    def test_an_invoice_is_never_called_a_draft_or_an_estimate(self):
        """The owner's words: real invoices. Names in the code, the service and the database stay as they are."""
        allowed = {
            "Tax invoice": "One of the titles a person can choose for their own invoice.",
            "title heading tax invoice billing statement numbering tax discounts payment terms due net days vat rounding":
                "What someone may type to find a setting. It is never shown.",
            "resume editing draft estimate": "What someone may type in search, as on the web. It is never shown.",
            "create editor draft estimate": "What someone may type in search, as on the web. It is never shown.",
            "saved drafts estimates documents archive": "What someone may type in search, as on the web. It is never shown.",
            "draft": "A word someone may type to Aries. It is never shown.",
            "Invalid draft input": "What the service answers. People read other words in its place.",
            "estimate": "The old name of an invoice without a number. It becomes Invoice before anyone reads it.",
            "drafts": "A key of the service's answer.",
            "provisional": "A value of the service's answer.",
            "Drafts": "A folder on the device that nobody sees.",
        }
        said, apple = set(), APPS / "apple"
        for source in chain((apple / "Vayad").rglob("*.swift"), (apple / "Shared").rglob("*.swift"), (apple / "VayadWidgets").rglob("*.swift")):
            for text in swift_texts(source.read_text()):
                # Paths, columns and queries have no spaces. A single word is still checked.
                # A pattern with word edges reads what someone wrote to Aries.
                is_code = r"\b" in text or not re.search(r"\s", text) and re.search(r"[/_=.%]", text)
                if is_code or not re.search(r"\b(drafts?|estimates?|provisional|tax invoices?)\b", text, re.IGNORECASE):
                    continue
                said.add(text)
                self.assertIn(text, allowed, f"{source.name} says it to a person")
        self.assertEqual(set(allowed) - said, set(), "A reason without its text")
        self.assertNotRegex((apple / "project.yml").read_text(), r"(?i)\b(drafts?|estimates?)\b")

    def test_simulators_stay_on_selected_sdk_with_device_specific_runtimes(self):
        def device(name, udid, available=True):
            return {"name": name, "udid": udid, "isAvailable": available}

        devices = {
            "com.apple.CoreSimulator.SimRuntime.iOS-27-3": [device("iPhone 17", "future")],
            "com.apple.CoreSimulator.SimRuntime.iOS-27-1-iPhone19-1": [device("iPhone Duo", "older")],
            "com.apple.CoreSimulator.SimRuntime.tvOS-27-2": [device("Apple TV", "tv")],
            "com.apple.CoreSimulator.SimRuntime.iOS-27-2-iPhone19-1": [device("iPhone Duo", "model")],
            "com.apple.CoreSimulator.SimRuntime.iOS-27-2": [
                device("iPhone 17", "missing", False), device("iPhone 18 Pro", "phone"),
                device("iPad (A16)", "pad"),
            ],
        }

        def select(family):
            return subprocess.run(
                [sys.executable, str(APPS / "apple/scripts/select_simulator.py"), family, "27.2"],
                input=json.dumps({"devices": devices}), text=True, capture_output=True, check=False,
            )

        self.assertEqual(select("iPhone").stdout.strip(), "phone")
        self.assertEqual(select("iPad").stdout.strip(), "pad")
        devices.pop("com.apple.CoreSimulator.SimRuntime.iOS-27-2")
        self.assertEqual(select("iPhone").stdout.strip(), "model")
        missing = select("iPad")
        self.assertNotEqual(missing.returncode, 0)
        self.assertIn("No available iPad simulator for iOS 27.2", missing.stderr)

    def test_a_stalled_simulator_restarts_once_and_other_failures_stop_the_check(self):
        path = APPS / "apple/scripts/boot_simulator.py"
        spec = importlib.util.spec_from_file_location("boot_simulator", path)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        stall = subprocess.TimeoutExpired("simctl", 1)
        broken = subprocess.CalledProcessError(1, "simctl")

        def attempt(*results):
            calls, answers = [], iter(results)

            def runner(command, timeout):
                self.assertGreater(timeout, 0)
                calls.append(command[2])
                answer = next(answers)
                if answer is not None:
                    raise answer
            with redirect_stdout(StringIO()):
                try:
                    module.boot("phone", runner)
                except (subprocess.TimeoutExpired, subprocess.CalledProcessError) as error:
                    return calls, error
            return calls, None

        self.assertEqual(attempt(None), (["bootstatus"], None))
        self.assertEqual(attempt(stall, None, None), (["bootstatus", "shutdown", "bootstatus"], None))
        self.assertEqual(attempt(stall, None, stall), (["bootstatus", "shutdown", "bootstatus"], stall))
        self.assertEqual(attempt(broken), (["bootstatus"], broken))
        self.assertEqual(attempt(stall, broken), (["bootstatus", "shutdown"], broken))

    def test_each_apple_device_family_is_tested_on_its_own_mac(self):
        workflow = (APPS.parent / ".github/workflows/mobile-verification.yml").read_text()
        # tools/mac_checks.py lists the families. test_mac_checks.py covers which ones need a Mac.
        self.assertIn("device: ${{ fromJSON(needs.macs.outputs.devices) }}", workflow)
        self.assertIn('verify-simulators.sh "$DEVICE"', workflow)
        # The manual Codemagic build still covers both families in one run.
        script = (APPS / "apple/scripts/verify-simulators.sh").read_text()
        self.assertIn("families=(iPhone iPad)", script)
        wrong = subprocess.run(["bash", "-c", "xcrun() { echo 27.2; }; export -f xcrun; bash \"$0\" Watch",
                                str(APPS / "apple/scripts/verify-simulators.sh")], capture_output=True, text=True, check=False)
        self.assertEqual(wrong.returncode, 2)
        self.assertIn("Unknown device family: Watch", wrong.stderr)

    def test_android_packaging(self):
        root = APPS / "android"
        config = json.loads((root / "capacitor.config.json").read_text())
        self.assertEqual(config["appId"], ID)
        self.assertIs(config["server"]["cleartext"], False)
        self.assertEqual(config["server"]["androidScheme"], "https")
        self.assertEqual(config["server"]["hostname"], "vayad.nasrinai.com")
        self.assertNotIn("url", config["server"])
        app = root / "android/app"
        gradle = (app / "build.gradle").read_text()
        self.assertIn(f"applicationId '{ID}'", gradle)
        self.assertIn("applicationIdSuffix '.debug'", gradle)
        application = ElementTree.parse(app / "src/main/AndroidManifest.xml").find("application")
        self.assertIsNotNone(application)
        for key in ("allowBackup", "usesCleartextTraffic"):
            self.assertEqual(application.get("{http://schemas.android.com/apk/res/android}" + key), "false")
        # Android 12 and later still copies an app to a new phone when backups are off. Drafts and clients must stay.
        rules = application.get("{http://schemas.android.com/apk/res/android}dataExtractionRules").removeprefix("@")
        for way in ElementTree.parse(app / f"src/main/res/{rules}.xml").getroot():
            self.assertEqual({(rule.tag, rule.get("domain"), rule.get("path")) for rule in way},
                             {("exclude", domain, ".") for domain in ("root", "file", "database", "sharedpref", "external")}, way.tag)
        # Another app gets one shared PDF, by a permission for that file. No other folder is offered.
        android = "{http://schemas.android.com/apk/res/android}"
        [provider] = application.findall("provider")
        self.assertEqual((provider.get(android + "exported"), provider.get(android + "grantUriPermissions"),
                          provider.get(android + "authorities")), ("false", "true", "${applicationId}.shared"))
        paths = ElementTree.parse(app / "src/main/res/xml/shared_files.xml").getroot()
        self.assertEqual([(path.tag, path.get("path")) for path in paths], [("cache-path", "shared/")])

    def test_apple_distribution(self):
        root = APPS / "apple"
        project = (root / "project.yml").read_text()
        ids = re.findall(r"^\s*PRODUCT_BUNDLE_IDENTIFIER:\s*(\S+)\s*$", project, re.M)
        self.assertEqual(ids, [ID, ID + ".widgets", ID + ".tests", ID + ".public-tests"])
        self.assertIn('TARGETED_DEVICE_FAMILY: "1,2"', project)
        self.assertRegex(project, r"Release:\s+VAYAD_API_BASE_URL: https://vayad\.nasrinai\.com\s")
        privacy = plistlib.loads((root / "Vayad/PrivacyInfo.xcprivacy").read_bytes())
        self.assertTrue(privacy["NSPrivacyAccessedAPITypes"])
        entitlements = plistlib.loads((root / "SignIn-iOS.entitlements").read_bytes())
        self.assertIn("Default", entitlements["com.apple.developer.applesignin"])

    def test_widgets_share_one_file_and_never_a_sign_in(self):
        root = APPS / "apple"
        project = (root / "project.yml").read_text()
        app = plistlib.loads((root / "SignIn-iOS.entitlements").read_bytes())
        widgets = plistlib.loads((root / "VayadWidgets/VayadWidgets.entitlements").read_bytes())
        group = ["group." + ID]
        self.assertEqual(app["com.apple.security.application-groups"], group)
        self.assertEqual(widgets, {"com.apple.security.application-groups": group})
        self.assertNotIn("keychain-access-groups", app)
        # Apple rejects a widget whose version differs from the app's.
        for key in ("CFBundleShortVersionString: $(MARKETING_VERSION)", "CFBundleVersion: $(CURRENT_PROJECT_VERSION)"):
            self.assertEqual(project.count(key), 2)
        shown = "".join(f.read_text() for folder in ("VayadWidgets", "Shared") for f in (root / folder).glob("*.swift"))
        for forbidden in ("URLSession", "URLRequest", "SecItem", "access_token", "refresh_token", "clientName", "https://"):
            self.assertNotIn(forbidden, shown)
        self.assertNotIn("vayad-widget", project, "Other apps must not be able to open these addresses")

    def test_siri_actions_need_an_unlocked_phone_and_cannot_save_or_send(self):
        intents = (APPS / "apple/Vayad/Features/VayadIntents.swift").read_text()
        self.assertEqual(intents.count(": AppIntent {"), 3)
        self.assertEqual(intents.count("{ .requiresLocalDeviceAuthentication }"), 3)
        for forbidden in ("URLSession", "workspace(", "DraftStore", "NativeAccount", "UserDefaults"):
            self.assertNotIn(forbidden, intents)

    def test_the_saved_sign_in_needs_face_id_on_this_device(self):
        vault = (APPS / "apple/Vayad/Core/SessionVault.swift").read_text()
        self.assertIn("kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly", vault)
        self.assertIn(".userPresence", vault)
        self.assertNotIn("kSecAttrSynchronizable", vault)

    def test_apple_catalog_uses_the_same_opaque_launcher_in_both_appearances(self):
        script = APPS / "apple/scripts/import_app_icon.py"
        spec = importlib.util.spec_from_file_location("launcher", script)
        launcher = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(launcher)
        catalog = (launcher.ICONSET / "Contents.json").read_bytes()
        with tempfile.TemporaryDirectory() as scratch, redirect_stdout(StringIO()):
            launcher.ICONSET = Path(scratch)
            launcher.main()
            self.assertEqual((Path(scratch) / "Contents.json").read_bytes(), catalog)
            rows = json.loads(catalog)["images"]
            ios = [row for row in rows if row.get("platform") == "ios"]
            self.assertEqual(len(ios), 2)
            self.assertNotIn("appearances", ios[0])
            self.assertEqual(ios[1]["appearances"], [{"appearance": "luminosity", "value": "dark"}])
            self.assertEqual(sum(row["idiom"] == "mac" for row in rows), 10)
            for row in rows:
                points = int(row["size"].split("x")[0])
                size = points * int(row.get("scale", "1x")[:-1])
                data = (Path(scratch) / row["filename"]).read_bytes()
                self.assertEqual(data, (APPS.parent / f"public/logo/vayad-icon-{size}.png").read_bytes())
                if row in ios:
                    self.assertEqual(size, 1024)
                    self.assertEqual(data[24:26], bytes((8, 2)))  # RGB, no alpha channel

    def test_android_adaptive_launcher_matches_the_original_folds(self):
        src = APPS / "android/android/app/src/main"
        key = "{http://schemas.android.com/apk/res/android}"
        app = ElementTree.parse(src / "AndroidManifest.xml").find("application")
        for attr in ["icon", "roundIcon"]:
            self.assertEqual(app.get(key + attr), "@mipmap/vayad_launcher")
        adaptive = ElementTree.parse(src / "res/mipmap-anydpi-v26/vayad_launcher.xml")
        self.assertEqual(adaptive.find("background").get(key + "drawable"), "@android:color/white")
        self.assertEqual(adaptive.find("foreground").get(key + "drawable"), "@drawable/vayad_plane")
        vector = ElementTree.parse(src / "res/drawable/vayad_plane.xml").getroot()
        svg = ElementTree.parse(APPS.parent / "public/vayad-dispatch.svg")
        self.assertEqual(svg.find("{*}rect").get("fill"), "#ffffff")
        shape = svg.find(".//{*}path").get("d")
        layers = svg.findall("{*}use")
        self.assertEqual([layer.get("fill") for layer in layers], ["#d1b939", "#000000"])
        groups = vector.findall("group")
        self.assertEqual(len(groups), len(layers))
        left, top, width, height = map(int, svg.getroot().get("viewBox").split())
        for group, layer in zip(groups, layers):
            path = group.find("path")
            self.assertEqual(path.get(key + "pathData"), shape)
            self.assertEqual(path.get(key + "fillColor").lower(), layer.get("fill"))
            for axis, origin, extent, field in [("x", left, width, "Width"), ("y", top, height, "Height")]:
                center = int(vector.get(key + "viewport" + field)) / 2
                self.assertEqual(int(group.get(key + "translate" + axis.upper())) - center,
                                 int(layer.get(axis)) - origin - extent / 2)

    def test_apple_disclosures_and_support_do_not_depend_on_billing(self):
        root = APPS / "apple/Vayad"
        policy = plistlib.loads((root / "PrivacyInfo.xcprivacy").read_bytes())
        self.assertIs(policy["NSPrivacyTracking"], False)
        self.assertFalse(policy.get("NSPrivacyTrackingDomains"))
        types = policy["NSPrivacyCollectedDataTypes"]
        names = {item["NSPrivacyCollectedDataType"] for item in types}
        self.assertEqual(len(types), len(names))
        self.assertEqual(names, {"NSPrivacyCollectedDataType" + name for name in (
            "UserID", "EmailAddress", "Name", "PhoneNumber", "PhysicalAddress", "OtherUserContactInfo", "PaymentInfo", "OtherFinancialInfo", "PurchaseHistory",
            "PhotosorVideos", "OtherUserContent", "CustomerSupport", "OtherDiagnosticData", "OtherDataTypes", "CoarseLocation",
        )})
        # The answers typed into App Store Connect come from this table, so both have to name the same types.
        answers = (APPS.parent / "store/README.md").read_text().split("### Apple: App Privacy")[1].split("Answer **No**")[0]
        told = re.findall(r"^\| ([A-Z][A-Za-z ]+) \| Yes", answers, re.M)
        self.assertEqual({"NSPrivacyCollectedDataType" + name.replace(" ", "") for name in told}, names)
        for item in types:
            self.assertIs(item["NSPrivacyCollectedDataTypeTracking"], False)
            self.assertIs(item["NSPrivacyCollectedDataTypeLinked"], True)
            purposes = ["NSPrivacyCollectedDataTypePurposeAppFunctionality"]
            if item["NSPrivacyCollectedDataType"] == "NSPrivacyCollectedDataTypeCoarseLocation":
                purposes.append("NSPrivacyCollectedDataTypePurposeProductPersonalization")
            self.assertCountEqual(item["NSPrivacyCollectedDataTypePurposes"], purposes)
        sign_in = (root / "Features/SignInView.swift").read_text()
        self.assertIn("requestedScopes = [.email]", sign_in)
        plans = (root / "Features/PlanView.swift").read_text()
        # Only the two store-owned support destinations are allowed. No external checkout.
        self.assertEqual(re.findall(r'https?://[^"]+', plans), [
            "https://apps.apple.com/account/subscriptions", "https://reportaproblem.apple.com/",
        ])
        self.assertNotIn("Billing period", plans)
        self.assertIn("mailto:support@nasrinai.com", plans)

    def test_help_requires_sign_in_and_explains_clearing_older_device_records(self):
        documents = json.loads((APPS.parent / "contracts/policies/documents.json").read_text())
        help_topics = {item["heading"]: item["body"] for item in documents["support"]["sections"]}
        for heading in ["Where is my invoice?", "How can I export or remove data?", "How do I schedule a reminder?"]:
            self.assertIn("Apple", help_topics[heading])
        self.assertIn("Sign in", help_topics["Where do I start?"])
        self.assertIn("sign in", help_topics["How do I use a template?"])
        self.assertNotIn("local mode", str(documents).lower())
        self.assertIn("Clear previous local data", str(documents["delete-account"]))
        self.assertIn("sign in", str(documents["terms-of-service"]).lower())
        self.assertIn("sign in", str(documents["privacy-policy"]).lower())
        self.assertIn("Privacy & security", help_topics["How can I export or remove data?"])
        for name in ["terms-of-service", "privacy-policy", "retention"]:
            self.assertEqual(documents[name]["status"], "published")
        self.assertIn("Android", help_topics["How do I sign in?"])

    def test_native_public_readers_and_lock_are_covered(self):
        apple = APPS / "apple"
        for feature in ["WelcomeView", "SignInView"]:
            screen = (apple / f"Vayad/Features/{feature}.swift").read_text()
            self.assertGreater(screen.count(".sheet("), 0)
            self.assertEqual(screen.count(".modifier(AppLockPrivacyCover())"), screen.count(".sheet("))
        spec = (apple / "project.yml").read_text()
        self.assertIn("type: bundle.ui-testing", spec)
        self.assertIn("targets: [VayadTests, VayadPublicTests]", spec)
        source = (apple / "VayadPublicTests/ReaderTests.swift").read_text()
        for screen in ["Privacy Policy", "Help Center", "Unlock Vayad"]:
            self.assertIn(screen, source)
        self.assertNotIn("typeText(", source)

    def test_export_only_the_named_reader_screens_from_the_public_test(self):
        script = APPS / "apple/scripts/reader_screens.py"
        spec = importlib.util.spec_from_file_location("reader", script)
        reader = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(reader)
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            folder = root / "attachments"
            folder.mkdir()
            captures = []
            phone = ["phone-" + n for n in ("owed", "client", "settings", "widgets", "widgets-dark", "unlock", "review", "filled",
                                             "bell", "notices", "bell-seen-dark", "notices-clear")]
            intro = ["intro-" + n for n in ("open", "write", "style", "plan", "share")]
            listed = ("ReaderTests/", "ChatScreensTests/", "PhoneScreensTests/", "IntroScreensTests/")
            work = {test: list(names) for test, names in reader.SCREENS.items() if not test.startswith(listed)}
            self.assertIn("work-home", work["WorkScreensTests/testHomeScreens"])
            for variant in ("code", "code-dark", "code-large", "code-factor"):
                self.assertIn("settings-" + variant, work["SettingsScreensTests/testSigningIn"])
            self.assertIn("invoice-review", work["InvoiceScreensTests/testTheReview"])
            for name in ("privacy", "help", "chat-bar", "chat-empty", "chat-typing", "chat-talk", "chat-dark", *phone, *intro, *chain(*work.values()), "debug"):
                source = folder / (name + ".png")
                source.write_bytes(b"\x89PNG\r\n\x1a\n" + name.encode())
                captures.append({"suggestedHumanReadableName": f"vayad-{name}_test.png",
                                 "exportedFileName": source.name})
            settings = []
            for test, names in reader.SCREENS.items():
                if not test.startswith("SettingsScreensTests/"):
                    continue
                shown = []
                for name in names:
                    source = folder / f"{name}.png"
                    source.write_bytes(b"\x89PNG\r\n\x1a\n" + name.encode())
                    shown.append({"suggestedHumanReadableName": f"vayad-{name}_test.png", "exportedFileName": source.name})
                settings.append({"testIdentifier": f"{test}()", "attachments": shown})
            self.assertTrue(settings)
            manifest = [{"testIdentifier": "ReaderTests/testPublicDocumentsAndReturnToApp()",
                         "attachments": captures[:2] + captures[-1:]},
                        {"testIdentifier": "ChatScreensTests/testChatSheetScreens()", "attachments": captures[2:7] + captures[-1:]},
                        {"testIdentifier": "PhoneScreensTests/testPhoneScreens()", "attachments": captures[7:13]},
                        {"testIdentifier": "PhoneScreensTests/testASentenceIsShownAsAnInvoiceToReview()", "attachments": captures[13:15]},
                        {"testIdentifier": "PhoneScreensTests/testNotificationScreens()", "attachments": captures[15:19]},
                        {"testIdentifier": "IntroScreensTests/testEverySceneHasItsPictureAndWords()", "attachments": captures[19:24] + captures[-1:]},
                        *({"testIdentifier": f"{test}()", "attachments": [c for c in captures if c["exportedFileName"][:-4] in names] + captures[-1:]}
                          for test, names in work.items()),
                        {"testIdentifier": "AnotherTest", "attachments": captures}]
            (folder / "manifest.json").write_text(json.dumps(manifest))
            reader.collect(folder, "iphone")
            self.assertEqual({f.name for f in root.glob("*.png")}, {
                "iphone-privacy.png", "iphone-help.png", "iphone-chat-bar.png", "iphone-chat-empty.png", "iphone-chat-typing.png",
                "iphone-chat-talk.png", "iphone-chat-dark.png", *(f"iphone-{n}.png" for n in chain(phone, intro, *work.values()))})
            (folder / "manifest.json").write_text(json.dumps(manifest[:1]))
            with self.assertRaises(ValueError):
                reader.collect(folder, "ipad")
            captures[0]["exportedFileName"] = "../iphone-privacy.png"
            (folder / "manifest.json").write_text(json.dumps(manifest))
            with self.assertRaises(ValueError):
                reader.collect(folder, "ipad")

    def test_mobile_checks_cannot_publish_or_sign_a_release(self):
        workflow = (APPS.parent / ".github/workflows/mobile-verification.yml").read_text()
        self.assertIn("  pull_request:", workflow)
        for forbidden in ("pull_request_target", "workflow_dispatch", "secrets.", "id-token:", "push:", "self-hosted", "xlarge"):
            self.assertNotIn(forbidden, workflow)
        jobs = re.findall(r"^    runs-on: (\S+)", workflow, re.MULTILINE)
        self.assertEqual(set(jobs), {"ubuntu-24.04", "xcode-27"})
        self.assertEqual(len(jobs), workflow.count("if: github.event.repository.private == false"))
        self.assertEqual(len(jobs), workflow.count("persist-credentials: false"))
        self.assertIn("permissions:\n  contents: read", workflow)
        uses = re.findall(r"uses: ([^\s]+)", workflow)
        self.assertTrue(uses)
        for action in uses:
            self.assertRegex(action, r"^(?:actions|astral-sh)/[\w-]+@[a-f0-9]{40}$")
        self.assertNotIn(".aab", workflow)
        self.assertNotIn(".apk", workflow)
        self.assertNotIn(".ipa", workflow)
        self.assertNotRegex((APPS.parent / "codemagic.yaml").read_text(), r"(?m)^\s*(?:triggering|publishing):")
        self.assertIn("CODE_SIGNING_ALLOWED=NO", (APPS / "apple/scripts/verify-simulators.sh").read_text())
        self.assertIn("apps/android/scripts/verify.sh", workflow)

    def test_mobile_builders_match_the_selected_sdks(self):
        workflow = (APPS.parent / ".github/workflows/mobile-verification.yml").read_text()
        self.assertIn("/Applications/Xcode_27.2.app/Contents/Developer", workflow)
        self.assertIn("iphoneos --show-sdk-version", workflow)
        self.assertIn("xcode: '27.2'", (APPS.parent / "codemagic.yaml").read_text())
        sdk = (APPS / "android/scripts/prepare-sdk.sh").read_text()
        self.assertIn("cmdline-tools/latest/bin", sdk)
        self.assertIn("platforms;android-37.2", sdk)
        self.assertIn("build-tools;37.0.0", sdk)
        self.assertIn("system-images;android-37.2", workflow)
        self.assertIn("/Applications/Xcode_27.2.app/Contents/Developer", (APPS.parent / ".github/workflows/iphone-testflight.yml").read_text())
        android = APPS / "android/android"
        self.assertIn("com.android.tools.build:gradle:9.5.3", (android / "build.gradle").read_text())
        wrapper = (android / "gradle/wrapper/gradle-wrapper.properties").read_text()
        self.assertIn("gradle-9.9.4-bin.zip", wrapper)
        self.assertRegex(wrapper, r"distributionSha256Sum=[0-9a-f]{64}")
