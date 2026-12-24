# iPhone Siri, widgets and Apple Intelligence: implementation plan

**Goal:** the iPhone app stays signed in behind Face ID, fills an invoice from one sentence, and shows what clients owe in the app, on widgets and through Siri.

**Architecture:** one new read-only endpoint gives totals. The app keeps its sign-in in a Face ID protected Keychain item, and writes a small file that the widget and Siri read. Apple's model sits behind a protocol, and plain Swift checks each value it returns.

**Spec:** [design](../specs/2026-12-24-iphone-siri-widgets-design.md). Carried out in this session, task by task, test first where the code can be tested without Apple hardware. Swift runs only on the Mac jobs.

## Constraints
- iOS 17 and macOS 14 stay supported. Apple's model needs iOS 26 or macOS 26. The widget is iOS only.
- No new dependency. Pushed migrations stay unchanged.
- App Group `group.com.nasrinai.vayad`, widget ID `com.nasrinai.vayad.widgets`.
- Tests never use a real account, a real Keychain item or Apple's model.

## Review focus
1. A renewal that succeeds at the provider but whose follow-up request fails: the new sign-in must already be saved.
2. Returning from the background after the sign-in ran out: Face ID, never a silent renewal.
3. A model that adds up, invents or swaps a number.
4. A second person signing in after a lock: no draft or contact from the first.
5. Two sheets at once when a widget or Siri opens the app over an open sheet.

## Tasks
- [x] **1. Server.** `vayad_private.read_open_estimates(actor, session, aal) returns jsonb` in a new migration, `supabase/tests/open-estimates.sql`, both workflows, the hash list. `GET /api/v1/personal/receivables?today=` in `services/api/client_profiles.py` returning `{money: [{currency, due, overdue, due_count, overdue_count}], clients: [{id, name, currency, due, overdue}]}`. Contract and generated types.
- [ ] **2. Sign-in.** `Core/SessionVault.swift` (`SessionVault`, `KeychainVault`, `SavedSession`); `Grant.refresh_token` and `assurance`; `NativeAccount.resume(context:)`, renewal, lock on expiry; `DraftStore.renew`; unlock screen; one Face ID prompt when App Lock is on. Tests with an in-memory vault. Policy text.
- [ ] **3. One sentence.** `Core/InvoiceReading.swift` (`InvoiceReading`, `RawInvoice`, `InvoiceIdea.grounded`), `Core/AppleInvoiceReader.swift`, `ChatStore` answers, `DraftStore.fill`. Tests for grounding.
- [ ] **4. Owed.** `Core/Receivables.swift`, `Shared/OwedSnapshot.swift`, Home section, `Features/ClientProfileView.swift`, settings page. Tests for decoding, hidden amounts and sign-out.
- [ ] **5. Widgets and Siri.** `VayadWidgets` target, `Core/AppRouter.swift`, `Features/VayadIntents.swift`, entitlements, build settings. Tests for routing and spoken answers.
- [ ] **6. Checks.** Pictures of the new screens and widgets from both simulators, repository tests, handoff, draft pull request.
