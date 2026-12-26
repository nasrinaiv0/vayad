# Reminders on iPhone and iPad

## What the page does now

**26 December 2026.** Automation is a page of its own, with the same map and list as the web and Android app. It starts real
reminders.

1. The map is the person's own plan: when each reminder comes, in which app, and what it says. A plus on a line adds one.
   The plan stays on the device, for this account (`Core/PlanStudio.swift`, `Core/OwnPlan.swift`).
2. **Start reminders** asks for the clients and shows each unpaid invoice with the days its reminders come. One press makes a
   plan for each chosen invoice. An invoice that can't start says why (`Core/ReminderOffer.swift`, `Core/ReminderStart.swift`,
   `Features/StartReminders.swift`).
3. **Running reminders** shows what comes next for each invoice, and how to pause or stop it. The service keeps the plans and
   decides every day (`services/api/message_plans.py`, `Core/MessageDesk.swift`, `Features/RunningReminders.swift`).
4. On its day Vayad gets the text ready. The person opens the app the client uses and presses send there. Vayad can't see
   whether they did, so it asks. A paid or archived invoice gets no more reminders.

Nothing here sends by itself. See [message channels](message-channels.md) for what each app allows.

## The preview it replaced

The rest of this page is the record of 21 December. The preview read the plan of a business workspace. Its screen is gone. The
model behind it stays (`Core/AutomationRule.swift`, `Core/AutomationForecast.swift`, `Core/PlanDraft.swift`), and
`tools/verify_apple_reminders.py` still compares it with the service.

**21 December 2026 · [PR #44](https://github.com/nasrinaiv0/vayad/pull/44) · Codex implementation**

This screen let a signed-in subscriber test reminder timing and payment outcomes. It had no controls for approving a collection, changing a balance, enrolling a client or sending mail. Start with [AGENTS.md](../../AGENTS.md). Read the latest PR head and its checks before using this record. The branch started from `fba39d37c9987385826a66a7fa4f6483c11c6c33`. The signed-in entry policy in [PR #43](https://github.com/nasrinaiv0/vayad/pull/43) supersedes older device-only onboarding on that base.

### Follow one preview

1. The Automation tab shows [ReminderPreviewView](../../apps/apple/Vayad/Features/ReminderPreviewView.swift). A Free account sees what it does and what Premium adds. Keep the subscription check and the grant checks on both sides of each request. The entry point needs the newer Settings links, account deadlines and privacy controls when integrating #43.
2. The view reads `/api/v1/automation/group-collection/template` into [AutomationRule](../../apps/apple/Vayad/Core/AutomationRule.swift), and [PlanDraft](../../apps/apple/Vayad/Core/PlanDraft.swift) changes it. A sheet edits a copy. Cancel discards it. Apply changes the preview only. Preserve calendar dates in the device zone, wall times in the rule zone, the due-date offsets and every condition, also those this version doesn't know. Never send invoice lines, recipient details or client names.
3. The encoder submits rule, issue date, due date, the displayed calculation instant and optional synthetic facts to `POST /api/v1/automation/preview`. Both endpoints require server-side preview access. The [service](../../services/api/collection_decisions.py) resolves business days, daylight-saving transitions, late runs, payment holds and send limits. Keep that authority on the server.
4. The app checks step identity, the payment path, checkpoints, ordered UTC and local timestamps representing the same instant, explicit hold fields and the email cap. The service owns the schedule and safety decisions. [PlanMap](../../apps/apple/Vayad/Features/PlanMap.swift) uses the service's answer to highlight eligible email branches. Recording activity cannot light a reminder. The outcome branch can still show Paid or Review. Dates alone show no eligible emails.
5. Changing inputs, backgrounding the app or tapping Refresh invalidates the displayed preview. The time under Schedule preview identifies the service input, in the rule zone. It is a snapshot. Refresh requests a new calculation. The preview never schedules background work.

### Reproduce the contract check

Run from the repository root with the locked Python environment, Swift 6 and current time-zone data. The command compiles the production model in a temporary directory. Only Linux needs the additional FoundationNetworking import. It makes no HTTP request. Install dependencies in advance when running offline.

```sh
uv run --locked --python 3.14.4 python -m tools.verify_apple_reminders
```

[The driver](../../tools/verify_apple_reminders.py) passes the actual Python template through [the Swift encoder and decoder](../../apps/apple/scripts/ReminderCheck.swift). Expect **4,382 comparisons**: the first plan in eight zones, six transition dates, two business-day settings, four caps and six scenarios (2,304), and plans that were changed in the app. The remaining three compare one 09:00 UTC reminder at 14:59, 15:00 and 15:01. Only the last is missed. With one email available, a missed courtesy email leaves the slot for the due-date notice. The test checks specific UTC instants for Los Angeles and Paris.

This command calls the Python function directly. Exercise HTTP authentication and plan enforcement separately. The [PR workflow](../../.github/workflows/apple-reminders.yml) runs it on Linux for public PRs touching the listed paths. [Mobile verification](../../.github/workflows/mobile-verification.yml) builds the same Swift files with Xcode for iPhone, iPad and Mac. Neither gives store approval.

The [Xcode 27.2 run](https://github.com/nasrinaiv0/vayad/actions/runs/50864609024) at `0aa2a476bb1a33ad8e8e10e9f0b8333510a655f2` passed both SDK type checks and all 2,307 comparisons. Codex also combined that source with #43 at `a96e526` in isolation and verified 37 portable Swift tests, 40 repository checks and the same comparisons. Independent source review found no further blocker. The on-device steps below are still open.

### Acceptance before integration

- Run [PlanTests](../../apps/apple/VayadTests/PlanTests.swift) and [AutomationTests](../../apps/apple/VayadTests/AutomationTests.swift) in the Vayad scheme on iPhone, iPad and Mac. Follow the [Apple build guide](../../apps/apple/README.md) on the revision being tested. Record the SHA, SDK, device and results. Check both the feature branch and the combined candidate.
- Test a balance of 12,50 in French and ١٢٫٥٠ in Arabic for EUR. Both represent 1,250 minor units. Reject grouping, mixed separators, negative amounts and fractional yen. Edit the amount on a disputed or proof-pending case and confirm its reason survives.
- Inspect date-only, paid, replied, disputed, pending-proof, capped unpaid and fully eligible unpaid branches. Check the 30-day line originates at Still due. Try both Reduce Motion controls, large type, VoiceOver, light and dark themes and a narrow split view.
- Cancel each sheet, refresh across the grace deadline, then change the account or revoke access during the request. Old results must disappear. Confirm no mutation on the source invoice, no outbound messages and no client information in the request.

**Review history.** The initial model, map and response checks landed at `91edc54`, `a77e068` and `ac3442b`. Independent source review found misleading activity pulses, missing preview time, an ignored motion preference and decimal-pad input failures. The follow-up also preserves the reason on edits and covers missed sends and DST. Codex verified the 2,307 comparisons and 26 portable Swift tests locally. Follow the PR for exact subsequent CI results. Physical interaction, approved provider callbacks and release decisions remain separate.
