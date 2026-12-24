# Apple Intelligence, widgets and Siri for the iPhone app: design

**Status:** approved by the owner on 24 December 2026, including staying signed in behind Face ID. Lines marked "my call" were settled while writing this up.

**Why.** The owner wants the iPhone app to use Apple's on-device model, widgets and App Intents, so that a person can make an invoice in one sentence and see who owes them without digging through the app.

**Goals**
- Type "Invoice Maria 3 hours of design at 1,500, due in 14 days" and get the form filled in to check.
- See what is due and overdue on the Home Screen, with amounts hidden until the person allows them.
- "New invoice in Vayad", "Who owes me in Vayad?" and "Open a client in Vayad" with Siri and Shortcuts.
- Stay signed in, opened with Face ID.

**Not goals.** Sending, issuing or saving anything by itself, financial advice, sums made by the model, saving drafts from the iPhone, recording payments on the iPhone, a Mac or Android widget, Filipino in Apple's model (Apple does not support it).

**It has failed if** a number reaches the form that the person did not type, an amount shows on a widget before it was allowed, someone gets into the account without the device's own check, or signing out leaves anything behind.

## Approaches

| Part | Options | Chosen |
| --- | --- | --- |
| Sign-in | Keep in memory only; Keychain without a check; Keychain that asks for Face ID or the passcode each time it is read | The last one (owner) |
| What the widget reads | Its own sign-in; a small file the app writes | The file. A widget cannot ask for Face ID, so giving it a sign-in would mean storing one without protection |
| Reading a sentence | Online AI; Apple's model alone; Apple's model with every value checked against the typed text | The last one. Apple says its model is not suited to maths |
| What clients owe | One request per client; one server total | One server total. The server stays the only place that adds money |

## What the person sees

1. **Opening the app.** Face ID, then straight into the workspace. Cancelling leaves an "Unlock Vayad" button and "Sign in another way", which forgets the saved sign-in. Without a device passcode nothing is saved, and the app behaves as before.
2. **While it is open** the sign-in renews by itself. Coming back after it ran out asks for Face ID and keeps the open draft.
3. **Chat.** On a supported iPhone, Aries answers a billing sentence with what it understood and a "Review invoice" button. A missing or unclear part is named. An open draft is never replaced without asking. Everyone else keeps today's answers.
4. **Home (Premium)** gains "Owed to you": overdue and due for each currency, and the clients behind them. Tapping a client opens their page: money, estimates and activity, read only.
5. **Widgets.** "Owed to you" (small, medium and Lock Screen) and "New invoice" (small and Lock Screen). Counts always, amounts only after **Settings › Widgets & Siri › Show amounts**. The time of the last update is on the widget.
6. **Siri.** "Who owes me" answers aloud when amounts are allowed and were saved today. The phone must be unlocked. Otherwise it opens Vayad behind Face ID. "Open a client" asks for a name and opens it in Vayad; client names are never stored for Siri (my call).

## Rules

- The saved sign-in is one Keychain item: this device only, needs a passcode, read only after Face ID, Touch ID or the passcode. Vayad never sees face or fingerprint data. A reinstall starts signed out.
- The provider replaces the sign-in on every renewal. The new one is saved before anything else happens.
- Signing out, removing the account, a revoked Apple sign-in or a refused sign-in erases the saved sign-in and the widget file, and reloads the widgets.
- The widget file holds counts, a date and, only when allowed, amounts as text. No names, emails, tokens or invoice details.
- "Due" and "overdue" use the same rules as the client page on the web, from saved estimates and the payments the person recorded. Archived and fully paid estimates do not count. Currencies are never added together.
- Apple's model runs only on the device. Quantities, prices, names, days and currency are used only when they occur in the typed text. Totals come from the Vayad service.
- The assistant, the owed list and client pages stay Premium. A Free account's widget says so.

## What the owner has to do
- In Apple Developer: create the App Group `group.com.nasrinai.vayad`, add it to the Vayad App ID, create the App ID `com.nasrinai.vayad.widgets` with the same group, and make new provisioning profiles for both. A signed build fails until then.
- Try Apple's model, Face ID and Siri on a real iPhone. The simulator cannot show them.
- Approve one database update before this is merged. It only adds a function that reads.
