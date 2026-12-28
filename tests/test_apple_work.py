"""What the iPhone app copies from the shared contracts for clients, reminders and messages."""
import json
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CORE = ROOT / "apps/apple/Vayad/Core"
FEATURES = ROOT / "apps/apple/Vayad/Features"


class AppleWorkTests(unittest.TestCase):
    def test_the_calling_codes_are_the_shared_ones(self):
        regions = json.loads((ROOT / "contracts/markets/regions.json").read_text())
        copied = dict(re.findall(r"\b([A-Z]{2})(\d{1,3})\b", (CORE / "PhoneNumber.swift").read_text()))
        self.assertEqual(copied, {code: region["calling"] for code, region in regions.items() if region["calling"]})

    def test_the_message_cases_are_the_shared_ones(self):
        shared = json.loads((ROOT / "contracts/messages/cases.json").read_text())
        copied = json.loads((ROOT / "apps/apple/VayadTests/Fixtures/message-cases.json").read_text())
        self.assertEqual(copied["reminders"], shared["reminders"])
        self.assertEqual(copied["message"], shared["message"])
        self.assertEqual(copied["ways"], [way for way in shared["ways"] if way["device"] != "android"])

    def test_a_plan_says_what_is_wrong_in_the_web_apps_words(self):
        web = (ROOT / "apps/web/src/features/send/planDays.ts").read_text()
        words = re.findall(r"return '([A-Z][^']+\.)'", web[web.index("export function planProblem"):])
        self.assertEqual(len(words), 6)
        swift = (CORE / "ReminderDraft.swift").read_text()
        self.assertEqual([line for line in words if f'"{line}"' not in swift], [])

    def test_every_new_invoice_is_a_new_one(self):
        # Opening the editor alone goes on with the invoice that is open, and what is typed there changes that one.
        root = (ROOT / "apps/apple/Vayad/RootView.swift").read_text()
        opened = re.findall(r"onNewInvoice: \{ ([^}]+) \}", root)
        self.assertGreater(len(opened), 0)
        self.assertEqual(set(opened), {"begin(.blank)"})
        self.assertIn("case .newInvoice: close { begin(.blank) }", root)
        home = (FEATURES / "HomeView.swift").read_text()
        self.assertIn("ResumeCard(draft: draft, open: onResume)", home)
        self.assertIn("AppRouter.shared.open(.openInvoice)", (FEATURES / "AccountViews.swift").read_text())

    def test_a_saved_invoice_offers_its_reminders(self):
        web = (ROOT / "apps/web/src/features/automation/InvoiceSchedule.tsx").read_text()
        swift = (FEATURES / "InvoiceSchedule.swift").read_text()
        for title in ["Reminders", "Recurring invoices"]:
            words = re.search(rf'title="{title}" sub=(?:"([^"]+)"|\{{[^}}]*\'([^\']+)\'\}})', web)
            self.assertIn(f'Text("{title}")', swift)
            self.assertIn(f'Text("{words[1] or words[2]}")', swift)
        self.assertIn("InvoiceSchedule(desk: desk", (FEATURES / "EditorView.swift").read_text())

    def test_templates_offer_a_design_of_your_own(self):
        web = (ROOT / "apps/web/src/features/templates/DesignGallery.tsx").read_text()
        swift = (FEATURES / "TemplatesView.swift").read_text()
        title, words, picture = re.search(r"<strong>([^<]+)</strong> <span>([^{]+)\{.*? \? '([^']+)' : ''\}\.</span>", web).groups()
        for text in [title, f"{words}.", f"{words}{picture}."]:
            self.assertIn(f'"{text}"', swift)
        self.assertIn("onDesign: designs)", (ROOT / "apps/apple/Vayad/RootView.swift").read_text())

    def test_a_client_page_has_what_the_web_shows(self):
        web = ROOT / "apps/web/src/features/clients"
        page, reminders = ((FEATURES / name).read_text() for name in ("ClientProfileView.swift", "ClientReminders.swift"))
        self.assertIn("shownPhone(contact.phone)", (web / "profile/ClientPage.tsx").read_text())
        self.assertIn("PhoneNumber.shown(card.phone)", page)
        # What is ready for this client, with the invoice as its name, because every row is about them.
        self.assertIn("named={false}", (web / "profile/ClientReminders.tsx").read_text())
        self.assertRegex(reminders, r"ReadyNotices\(plans: ready, desk: desk, named: false")
        for words in ("doesn’t want reminders, so Vayad prepares none.", "Client settings"):
            self.assertIn(words, (web / "profile/ClientReminders.tsx").read_text())
            self.assertIn(words, reminders)
        # Adding someone opens their page, and deleting them is said on the page behind.
        self.assertIn("toast('Client added'", (web / "Clients.tsx").read_text())
        self.assertIn("toast('Client deleted'", (web / "profile/ClientPage.tsx").read_text())
        self.assertIn('WorkNotice("Client added")', page)
        self.assertIn('tell(WorkNotice("Client deleted"))', page)
        self.assertIn("show(Contact(card), isNew: true)", (FEATURES / "ClientsView.swift").read_text())

    def test_home_says_when_the_reminders_could_not_be_checked(self):
        words = "Your reminders couldn’t be loaded."
        self.assertIn(words, (ROOT / "apps/web/src/features/home/ReadyToSend.tsx").read_text())
        home = (FEATURES / "HomeView.swift").read_text()
        self.assertRegex(home, r'if case \.failed = messages\.shape \{\s+NoticeGroup\(title: "Ready to send"\) \{\s+ErrorState\(message: String\(localized: "' + words)
        # Pulling down asks for the reminders too.
        self.assertIn("async let messages: Void = account.refreshMessages(draft.capabilities)", home[home.index("func refresh()"):])

    def test_the_menu_of_the_review_has_the_order_of_the_web(self):
        web = (ROOT / "apps/web/src/features/invoices/ReviewPage.tsx").read_text()
        web = web[web.index("const items: MenuItem[]"):web.index("const note =")]
        page = (FEATURES / "ReviewView.swift").read_text()
        menu = page[page.index("private var more: some View"):page.index("// MARK: Doing it")]
        # The iPhone can also send the invoice as text, which the web doesn't offer.
        labels = [name for name in re.findall(r'(?<!\w)Label\("([^"]+)"', menu) if name not in ("Send as text", "Save the PDF")]
        self.assertEqual(labels, re.findall(r"label: '([^']+)'", web))

    def test_search_finds_the_same_actions_with_the_same_words(self):
        web = (ROOT / "apps/web/src/features/search/SearchDialog.tsx").read_text()
        actions = re.findall(r"key: 'a-(\w+)', group: 'Actions', label: '([^']+)', detail: '([^']+)',(?: words: '([^']+)',)? icon: \w+, opens: \{view: '[\w-]+'\}", web)
        ours = {"resume": "resume", "new": "newInvoice", "list": "invoices", "templates": "templates", "clients": "clients", "reminders": "reminders", "help": "help"}
        self.assertEqual([key for key, *_ in actions if key in ours], ["new", "list", "templates", "clients", "reminders", "help", "resume"])
        swift = (ROOT / "apps/apple/Vayad/Core/AppSearch.swift").read_text()
        for key, *words in actions:
            for kind, text in zip(("title", "detail", "keywords"), words):
                block = swift[swift.index(f"var {kind}: String"):]
                block = block[:block.index("\n    }\n")]
                if text:
                    self.assertIn(f'case .{ours[key]}: String(localized: "{text}")', block)

    def test_items_come_from_a_spreadsheet_as_on_the_web(self):
        folder = ROOT / "apps/web/src/features/invoices"
        dialog = (folder / "lineImport/LineImportDialog.tsx").read_text()
        web = " ".join("".join((folder / f"lineImport/{name}").read_text() for name in ("LineImportDialog.tsx", "ImportTable.tsx", "table.ts", "xlsx.ts")).split())
        editor, screen, sheet, file = ((ROOT / f"apps/apple/Vayad/{name}.swift").read_text()
                                       for name in ("Features/EditorView", "Features/ImportItems", "Core/ItemSheet", "Core/SheetFile"))
        self.assertIn("Import line items from a spreadsheet", (folder / "LineItems.tsx").read_text())
        self.assertIn('accessibilityLabel("Import line items from a spreadsheet")', editor)
        for words in ("Import line items", "Choose file", "CSV, TSV or Excel", "Paste cells", "Sheets or Excel", "Column guide", "Review import", "Preview",
                      "Copy rows from Sheets or Excel. Include the column names if you have them.", "Paste fewer rows or choose a file instead.",
                      "Nothing to import. Copy the cells again and paste them here.", "First row has column titles", "Nothing to add", "No description",
                      "Totals are calculated by the Vayad service after you add the items."):
            self.assertIn(words, web)
            self.assertIn(f'"{words}"', screen)
        for words in re.findall(r"(?:SpreadsheetError\('|error: ')([^']+)'", dialog + (folder / "lineImport/xlsx.ts").read_text()):
            # An older workbook can't be chosen here, and an iPhone always opens Excel files.
            if ".xls " not in words and "This browser" not in words:
                self.assertIn(f'"{words}"', file + screen)
        for reason in re.findall(r"skip\('([^']+)'\)", web):
            self.assertIn(f'"{reason}"', sheet)

    def test_small_words_are_those_of_the_web(self):
        web = ROOT / "apps/web/src/features"
        self.assertIn("<dt>Discount</dt>", (web / "invoices/EditorBar.tsx").read_text())
        self.assertIn('amount("Discount", discount', (FEATURES / "EditorView.swift").read_text())
        for twin, swift in (("clients/WaysFields.tsx", "ClientEditor.swift"), ("send/AskStep.tsx", "SendSheet.swift")):
            self.assertIn("@dirk", (web / twin).read_text())
            self.assertIn('prompt: Text(verbatim: "@dirk")', (FEATURES / swift).read_text())
        hint = "Type a username or paste a link to their profile."
        self.assertIn(hint, (web / "clients/WaysFields.tsx").read_text())
        self.assertIn(hint, (FEATURES / "ClientEditor.swift").read_text())
        # Back from the other app, the text can still be pasted there.
        self.assertIn("Copy the message", (web / "send/SendFlow.tsx").read_text())
        self.assertIn("SentQuestion(words: app.opened, copy: copy", (FEATURES / "SendPages.swift").read_text())

    def test_there_is_one_question_before_reminders_go(self):
        web = (ROOT / "apps/web/src/features/automation/own/RunningCard.tsx").read_text()
        question, words = re.search(r'title="(Remove[^"]+)".*?description="([^"]+)"', web, re.DOTALL).groups()
        found = {path.name for path in FEATURES.glob("*.swift") if question in path.read_text()}
        self.assertEqual(found, {"RemoveReminders.swift"})
        self.assertIn(words, (FEATURES / "RemoveReminders.swift").read_text())

    def test_only_one_place_puts_another_invoice_over_the_open_one(self):
        # It saves the open invoice first, or asks. Setup looks whether anything is open, and Data settings deletes it.
        calls = re.compile(r"draft\.(reset|startBlank|fill|duplicate)\(")
        found = {path.stem for path in FEATURES.glob("*.swift") if calls.search(path.read_text())}
        self.assertEqual(found, {"SetupView", "DataSettings"})
    def test_only_the_question_signs_out(self):
        """Signing out clears this device, so every button for it goes through the question that names what gets lost."""
        direct = {}
        for path in sorted((CORE.parent / "Features").glob("*.swift")):
            lines = [line.strip() for line in path.read_text().splitlines() if "account.signOut()" in line]
            if lines:
                direct[path.stem] = lines
        self.assertEqual(sorted(direct), ["AccountViews"])
        self.assertEqual(len(direct["AccountViews"]), 1)
        features = CORE.parent / "Features"
        # A deletion session can belong to someone other than the owner of locked work.
        # Entering and leaving the verification screen must never erase that work.
        self.assertIn('Button("Delete account") { account.startDeletion() }', (features / "SignInView.swift").read_text())
        self.assertIn('Button("Log out") { account.endSignIn() }', (features / "WelcomeView.swift").read_text())
        account = (CORE / "NativeAccount.swift").read_text()
        start = account.split("func startDeletion()", 1)[1].split("\n    }", 1)[0]
        self.assertNotIn("logout()", start)
        # Leaving a page of the sign-in is not logging out. What waits on this device stays.
        for page in ("UnlockView", "WelcomeView", "SignInView", "SignInCode"):
            self.assertIn("account.endSignIn()", (features / f"{page}.swift").read_text(), page)

    def test_a_sign_in_that_ended_speaks_the_web_apps_words(self):
        web = Path(ROOT / "apps/web/src/lib/leftRecords.ts").read_text(), Path(ROOT / "apps/web/src/main.tsx").read_text()
        account = (CORE / "NativeAccount.swift").read_text()
        start, with_invoice, alone = re.search(r"return '([^']+)' \+ \(kinds.includes\('draft'\) \? '([^']+)' : '([^']+)'\)", web[0]).groups()
        for words in (start + with_invoice, start + alone, re.search(r"denied \? '([^']+)'", web[1])[1]):
            self.assertIn(words, account)
        devices = re.search(r'description="(Other devices[^"]+)"', (ROOT / "apps/web/src/features/settings/AccountSessions.tsx").read_text())[1]
        self.assertIn(devices, (CORE.parent / "Features/SecuritySettings.swift").read_text())

    def test_one_thing_has_one_name_as_in_the_web_app(self):
        apple = CORE.parent
        said = {path.name: path.read_text() for path in apple.rglob("*.swift")}
        # Only the chat's suggestion plans: nothing starts there.
        plans = sorted(name for name, text in said.items() if '"Plan reminders' in text)
        self.assertEqual(plans, ["AriesRequest.swift", "ChatWelcome.swift"])
        web = ROOT / "apps/web/src/features"
        self.assertIn("title=\"Start reminders\"", (web / "send/PlanSheet.tsx").read_text())
        self.assertIn('.navigationTitle("Start reminders")', said["ReminderPlanForm.swift"])
        recurring = (web / "settings/RecurringDrafts.tsx").read_text()
        for words in ("Remove this schedule?", "Schedule removed.", "You can pause or remove the ones you have."):
            self.assertIn(words, recurring)
            self.assertTrue(any(words in text for text in said.values()), words)
        self.assertFalse([name for name, text in said.items() if "Cancel schedule" in text or "Cancel this schedule" in text])

    def test_new_invoice_never_opens_the_old_one(self):
        root = (CORE.parent / "RootView.swift").read_text()
        starts = re.findall(r"onNewInvoice: \{ ([^}]+) \}", root) + re.findall(r"case \.newInvoice: (.+)", root)
        self.assertEqual(len(starts), 5)
        for step in starts:
            self.assertIn("begin(.blank)", step)


if __name__ == "__main__":
    unittest.main()
