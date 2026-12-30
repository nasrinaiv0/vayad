# The base of the iPhone and iPad app

Four parts of the app are built on the files below. Read this first, then change only the files of your own part. The iPhone app follows the Android app in its names, order, icons and features, with Apple's own controls.

## What is there

| You need | Use | In |
| --- | --- | --- |
| Colours, sizes, glass | `Look.canvas`, `Look.card`, `.vayadGlass()` | `Shared/LookColours.swift`, `Vayad/Shared/Look.swift` |
| Text | `.vayadFont(.body, .semibold)`, never `.font(.system…)` | `Vayad/Shared/Look.swift` |
| An icon | `VayadIcon(.clients)`, drawn from the web app's icons | `Shared/VayadIcon.swift` |
| A page | `PageHeader` on the five main pages, `.innerPage("Title")` on every other one, `.sheetClose {}` on a sheet | `Components.swift`, `InnerPage.swift` |
| Cards and lines | `.card()`, `KPIGrid`, `VayadRow`, `StatusBadge`, `BalanceRow` | `Components.swift`, `Rows.swift` |
| A text field, choice, date or search | `NamedField`, `ChoiceField`, `DateField`, `SearchBox`; in a form `FieldRow`, `NumberRow`, `SettingsField`. All stand in `.fieldBox()` and turn red with `problem:` | `Fields.swift`, `FormParts.swift` |
| Buttons | `.buttonStyle(.vayadPrimary)`, `.vayadQuiet`, `.vayadDanger`, `IconButton` | `Controls.swift` |
| The main button of a form | `.formFoot { … }` on `SheetForm`, `SettingsForm` or a `Form`. It stays above the keyboard; put only the button and what went wrong in it | `Features/WorkParts.swift` |
| Width on an iPad | `.readingWidth()` on a `List` or `Form`, `.searchPage($words, "Search …")` on a long list to choose from | `Components.swift`, `Fields.swift` |
| Loading, nothing, a problem | `StateView`, `EmptyState`, `ErrorState` | `States.swift` |
| The service | `AccountService().vayad(.get, "/api/v1/…", grant: grant)` | `Core/ServiceRequest.swift` |
| The account database | `AccountService().database(…)` | `Core/ServiceRequest.swift` |

Most requests already have a name of their own: `businessProfile`, `changeProfile`, `invoices`, `nextInvoiceNumber`, `openDraft`, `save`, `deleteDraft`, `contacts`, `client`, `record`, `changeDesign`, `askAries`, `writeTerms`, `starterRule`, `tryOut`, `capabilities`.

## One page

```swift
struct ChooseClient: View {
    @Environment(NativeAccount.self) private var account
    @State private var state: LoadState<[Contact]> = .loading
    let choose: (Contact) -> Void

    var body: some View {
        ScrollView {
            StateView(state: state, loadingLabel: "Loading clients…", empty: EmptyState("No clients yet"), retry: load) { clients in
                VStack(spacing: 0) {
                    ForEach(clients) { client in
                        Button { choose(client) } label: {
                            VayadRow(verbatim: client.name, detail: client.email, icon: .clients, opens: true)
                        }
                        .buttonStyle(.plain)
                    }
                }
                .card()
            }
            .padding()
        }
        .background(Look.canvas)
        .innerPage("Choose a client")
        .task { await load() }
    }

    private func load() async {
        guard let grant = account.grant else { return }
        do {
            let page = try await AccountService().contacts(grant: grant)
            state = page.contacts.isEmpty ? .empty : .ready(page.contacts)
        } catch { state = .failed(error.localizedDescription) }
    }
}
```

Words of the app go in as plain text, so they can be translated. Words of a person go in as `verbatim`. Where the app keeps a sentence as a `String`, as everywhere in `Core`, write `String(localized:)`: `tests/test_apple_base.py` checks it.

## Rules

- The service decides. Never add up money, choose a plan or say that something was sent, paid or saved before it answered.
- Say invoice. "Draft" and "estimate" are names in the code (`DraftStore`, `ClientProfile.Estimate`), never words on a screen, on paper or in a message. Take the title, the name and the file name from `InvoiceWords`, which has the same rules as `invoice_words.py`.
- Show the next number, but count it as used only after the service has saved the invoice. A number that is taken comes back as 422 with a sentence for the person.
- Keep what you don't know. `BusinessProfile`, `DraftContent` and `AutomationRule` write back every field, also those of a newer app. Change the value you read, never build a new one over it.
- Keep a `DraftSave` and a `ReceivedPayment` until the service answered, and send the same one again. A new one counts twice.
- A capability that is missing is off. An answer card this version doesn't know is left out, and its words stay.
- Ask the person before the first question goes to Aries AI, and keep that choice for one account.
- Every control is at least 44 points, has a name for VoiceOver and works at the largest text size.
- Use only what works on iOS 17. Newer things go behind `if #available`.
- Never name another mobile platform or its store. Apple refuses it (guideline 2.3.10). `PlatformWords` leaves those parts out of the shared policies and help.

## Which part owns which file

| Part | Files |
| --- | --- |
| Shell | `RootView`, `VayadApp`, `AppRouter`, `ChatStore`, `Notices`, `AssistantComposer`, `ChatSheet`, `ChatDesigns`, `DesignPictures`, `NoticesView`, search |
| Invoices | `InvoiceBook` (the list and its states), `InvoiceNumber`, `InvoiceWords`, `InvoiceSection`, `InvoiceActions`, `NumberAndTitle`, `Stores`, `DraftDisk`, `DraftSaving`, `DraftCloud`, `Models`, `Money`, `InvoiceLogo`, `InvoicesView`, `EditorView`, `ImportItems`, `ItemSheet`, `SheetFile`, `InvoiceSchedule`, `DraftStart`, `EstimateShare`, `InvoicePDF`, `TemplatesView`, `DecimalField`, `DraftCurrencyPicker`, `LogoPicker` |
| Work | `Receivables`, `HomeFigures`, the `Plan…` files with `OwnPlan` (the person's own reminders as a map or a list), `ReminderOffer`, `ReminderStart`, `StartReminders`, `RunningReminders`, `RemoveReminders`, `MessagePlans`, `MessageDesk`, `SendDesk`, `SendSheet`, `SendPages`, `MessageLetter`, `RecurringDesk`, `HomeView`, `OwedSection`, `ClientsView`, `ClientProfileView`, `ReminderPreviewView` |
| Settings | `SettingsView`, `SettingsCatalog` and the pages it lists, `BusinessSettings`, `BusinessSetup`, `SetupFlow`, `TermsSheet`, `AiConsent`, `ReportSheet`, `HelpCenter`, `PrivacyDesk`, `RecordParts`, `LockPage`, `LockWindow`, `WidgetSettingsView`, `PlanView`, `SetupView`, `SignInView`, `WelcomeView`, `UnlockView`, `PolicyDraftView`, `PrivacyCenter`, `AppleDisconnectRow`, the `Intro…` files, `AccountSlots`, `DeviceAppLock`, `SessionVault`, `PrivacyRecord` |
| Base | Both `Shared` folders and every other file in `Core`. Ask for a change here instead of making a second version. |

## Where the parts meet

| From | To | How |
| --- | --- | --- |
| Aries or the sentence reader (shell) | The editor (invoices) | `ChatMessage.Action.reviewInvoice(InvoiceIdea)`. An `AnswerCard.draft` becomes one too. The person checks it before it is saved. |
| Aries (shell) | Templates and Automation | `AnswerCard.design`, `.reminders` and `.page` only open a page. Nothing is made or scheduled there by itself. |
| A notice (shell) | A client's page (work) | `ClientProfileView(id:name:)`. A notice's `estimate_id` is the first save of the invoice, so don't open that one. |
| A widget or Siri | Any page | `AppRouter.shared.open(…)`. The shell takes it once the account is open. |
| Any page | The editor (invoices) | `@State var start: DraftStart?` with `.startsDraft($start) { … }`. It keeps the open invoice safe: it is saved in the account first, or the person is asked. Never open the editor for "New invoice" without it, because what is typed there would change the invoice that is open. |
| Saving an invoice (invoices) | A client's usual look (work) | `keepDesign(_:for:email:grant:)` with the design that was saved |
| The review page and the list (invoices) | The app the client uses (work) | `SendSheet` with an `OutgoingInvoice`. The person presses send there, so never say "sent". |
| The map (work) | Reminders that run (work) | `StartFlow` asks which unpaid invoices, and `ReminderStart` makes one plan for each. Nothing starts before the person presses the button. |
| A payment on a client's page (work) | Home and the widgets | `account.refreshOwed()` after the service answered |
| Home (work) | The invoice list (invoices) | `RootView` keeps the wanted `InvoiceChoice` and gives it to `InvoicesView(wanted:)`. |
| A reminder that is due (work) | The notices (shell) | `account.notices.messages.ready` is the one list. `MessageDesk.check` runs before every reminder goes out, so a paid invoice or an old plan sends nothing. |
| A design in the chat (shell) | Templates (invoices) | `draft.useForNewInvoices(_:background:)`. Pictures live in `chats.pictures` until the app closes, and go when the chats go. |
| Settings | Invoices | `changeProfile(grant) { … }` writes the business, logo, colours and payment methods. The editor reads them with `businessProfile(grant)`. |
| Signing out (settings) | Everything | `NativeAccount` drops the invoice being made, chats, notices, the reminder map and widget figures. A new store that holds someone's data has to be dropped there too. |

`AutomationRule` with `AutomationForecast` reads the plan of a business workspace, and `PlanDraft` changes one. No screen shows them now. `tools/verify_apple_reminders.py` compares them with the service.

An optional [local weather background](apple-weather.md) follows the forecast while the app is open. It leaves the light, dark or device theme and the exported invoice unchanged.

## What the web has and this app doesn't

Say these are missing when someone asks, and never promise them in a store text.

- A choice for how dates look. Here dates follow the device's region.
- *Analyze with NasrinAI* and the blank CSV file when items are imported. Here a sheet gives items only, not the client, the dates or the notes.
- A switch for the startup animation. This app has none, only the introduction film.

## Checks

```sh
node tools/export-ios-icons.mjs --check
python3 -m unittest tests.test_apple_base tests.test_mac_checks tests.test_native_release tests.test_introduction
uv run --locked python -m tools.verify_apple_reminders
```

When an icon or colour of the web app changes, run `node tools/export-ios-icons.mjs` and commit what it writes. The Nunito files come from `tools/make_ios_fonts.py`. Xcode builds the app and runs `VayadTests` in the [mobile checks](../../.github/workflows/mobile-verification.yml).
