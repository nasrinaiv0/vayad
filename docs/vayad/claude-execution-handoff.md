# Vayad frontend implementation requirements

> **Current handoff · 31 December 2026.** Read and update [HANDOFF.md](../../HANDOFF.md) for each checkpoint. It records the active PR, four pending migrations, verification and the next owner decision. The material below preserves earlier requirements and decisions. Check the [publishing checklist](publishing-checklist.md) before acting.

> **Owner decision, 13 December 2026.** Codex owns all Vayad implementation,
> including every responsibility previously assigned to Claude. This covers
> web, Apple and Android UI, design, motion, performance, testing, debugging,
> engineering, documentation and remaining work. No Claude or Opus session
> is required. Historical assignments and model requirements are superseded.
> Independent review, security and release approvals remain separate.
> See the [responsibility charter](../../AGENTS.md) and [current work record](claude-completion-record.md#13-december--codex-implementation-ownership).

Use the requirements below on the local `codex/vayad-experience` branch. Earlier PR, routing, publication and executor instructions are historical. Check the current work record before treating an older unchecked item as missing.

PR #22 at `01410f0a2b33c5d3d168d1b06cf8ffcb4c26c265` and PR #24 are source references. The current work is local on top of draft PR #26. Record the actual executor, branch, change, test results and unresolved findings in the [work record](claude-completion-record.md) and [implementation queue](codex-handoff.md).

Read [AGENTS.md](../../AGENTS.md), [CLAUDE.md](../../CLAUDE.md), the
[frontend quality standard](frontend-quality.md),
[complete-draft contract](complete-draft-handoff.md), and the
[release checklist](master-release-checklist.md). Use the existing design system and original
assets. Keep current deployed behavior and synthetic test paths usable while capabilities are
off. Codex owns the backend contracts and release safety. A separate session owns independent
visual and accessibility review.

## P0 — Aries and Settings disclosure

- [ ] In `features/assistant/AssistantDialog.tsx`, `liveAssistant.ts` and `proposal.ts`,
  keep draft creation, names, amounts, dates, customer details and free-form requests in the
  on-device flow. Gate optional provider help with `GET /api/v1/capabilities` →
  `ai_assistant` and an account-scoped choice. The capability reports configuration; preserve fallback for quota or provider outages. For first use, explain that approved generic
  topics can use OpenRouter's configured zero-retention route and offer on-device mode.
- [ ] Use `POST /api/v1/assistant/propose` with the current personal session only for the
  approved questions “How do I make a draft?”, “How do I preview a template?” and
  “How do I print a draft?”. Keep `AssistantRequest` and `AssistantReply` from
  `apps/web/src/schema.ts`. On success, render `{"source":"model","proposal":{"kind":"answer",
  "text":"Open the invoice editor."}}` as text. On 401 or 403, continue on-device and show
  a recoverable session state. On 429, show the hourly limit. On 503, continue on-device.
  Guard late responses across account switches and exits. A model response cannot act on
  an invoice or propose financial fields.
- [ ] Align the live notice and Settings Privacy AI line in `features/settings/Settings.tsx`
  with the capability and account choice. Update the Aries benefit in
  `features/premium/Premium.tsx` to describe optional generic help and the on-device draft
  flow without promising model-generated drafts. Review wording with Codex and apply the same behavior
  to `apps/apple/Vayad/Features/AssistantComposer.swift` and the Capacitor web shell.
- [ ] Update `assistant-live.spec.ts` and Settings coverage. Assert that a fictional client,
  bank reference or amount never triggers a model API request, a generic help click can
  receive only an answer, opt-out and session switches stop live requests, and 429/503
  fallback is announced. Use intercepted API calls and synthetic data.

## P0 — Complete-draft recovery, Settings and account safety

- [ ] Build on `app/App.tsx`, `lib/cloudDrafts.ts`, `lib/draft.tsx`,
  `lib/workspace.ts`, `lib/personalRecords.ts`, `features/invoices/InvoiceEditor.tsx` and
  `InvoiceList.tsx`. Reuse revision and session handling already shipped on #22. Recover
  “Restore my edits” and the useful recovery scenarios from reference-only #23. Restore only
  edits from the active owner's account-scoped buffer, show their local status, reload the
  latest server revision, and require explicit review before trying a new save.
- [ ] Gate cloud writes on `complete_drafts_configured`. For
  `GET /api/v1/personal/drafts/{draft_id}`, show `{"status":"legacy"}` as an incomplete
  historical draft. For POST, send `DraftContent`, use the same draft UUID for an exact retry,
  and reconcile a 409 against the latest revision. Display the server snapshot's decimal
  strings and precision. On a real conflict, preserve both the latest server version and
  the user's unsaved edits. For deletion, use the latest revision and reflect a 204 only after
  the server confirms it. Successful local storage, successful cloud storage and pending
  sync each need distinct copy. Follow the [HTTP contract](complete-draft-handoff.md#http-contract).
- [ ] Finish Settings across `Settings.tsx`, `MarketPreferences.tsx`, `BusinessProfiles.tsx`,
  `PrivacyRequests.tsx`, `Policies.tsx` and `RecurringDrafts.tsx`. Verify paged
  `GET /api/v1/personal/records/{section}`, `next_after` and optional profile on the correct
  format version; make cancellation and partial download failures explicit. Keep deletion
  confirmation, expired-session and MFA states visible and clear device data on the approved
  account flow. Scope private sections and async results to the verified signed-in account.
  Use `AccountDialog.tsx`, `AuthenticatorChallenge.tsx` and the existing sign-in flow for
  recovery. Exercise a stale session and two synthetic owners.
- [ ] Keep searchable country, language and currency labels/codes sourced from
  `contracts/markets/catalog.json` and `GET /api/v1/settings/catalog`. Keep locale
  preference separate from available translated app text and market clearance. Show
  precision-free entries as unavailable for pricing. Preserve date, currency and text
  direction behavior on supported locales. Render the reviewed version and status of
  Terms, Privacy and Retention with the owner-approved copy from
  [the Philippine matrix](settings-ph-release.md) and
  [Settings readiness](settings-production-readiness.md). Withhold unapproved legal
  promises, fees, market availability and data-retention periods.
- [ ] Extend `complete-draft-cloud.spec.ts`, `private-drafts.spec.ts`,
  `recurring-and-export.spec.ts`, `account-mfa.spec.ts`, `settings.spec.ts`,
  `settings-ux.spec.ts` and `settings-fullscreen.spec.ts`. Cover offline recovery after
  restart, exact replay after a lost response, two tabs trying a successor, account A
  switching to account B during a save or export, revoked auth, legacy incomplete drafts,
  safe recurring source selection, and PHP, JPY, KWD and CLF formatting.

## P2 — Startup intro accepts taps during loading

- [ ] The existing Chromium test failed at PR #22 source
  `978a5cc82f201ad12f0cb2a19944ebfaa4b62ff0`. A click before the
  lazy intro scene mounts reaches the blocking `.intro-cover` in
  `features/intro/Intro.tsx`. That cover has no dismiss handler.
  `features/intro/IntroScene.tsx` installs skip handling once it mounts.
  The unchanged test failed in two of five local Chromium repetitions. A passing retry can miss the race. [Failed CI job](https://github.com/nasrinaiv0/vayad/actions/runs/48136150252/job/147725057489)
- [ ] Make the initial cover and loaded scene dismissible with one interaction.
  Preserve the entrance and scene exit for ordinary starts, once-per-session
  behavior, reduced motion, and Settings › Motion & sound. A dismissing click
  or supported key must neither activate Home controls nor navigate.
- [ ] Extend `apps/web/tests/startup-and-onboarding-layout.spec.ts` with
  deterministic deferred delivery of the scene module. Assert the cover is
  present, click before releasing the module, and verify that the overlay is
  removed within the existing 1.5-second threshold and stays dismissed.
  Verify the same protections once the scene has loaded and with keyboard
  dismissal. Keep the existing release assertions and record an independent
  frontend review against the exact revised head.

## P1 — Group Invoice Collection

- [ ] Check [PR #24](https://github.com/nasrinaiv0/vayad/pull/24) at the current head and use
  its [contract and acceptance cases](https://github.com/nasrinaiv0/vayad/blob/0f267423ae0e1c3988325ee4409b22c4ca076c7f/docs/vayad/group-invoice-collection.md).
  For web presentation use `features/automation/AutomationStudio.tsx`,
  `features/clients/ClientDetail.tsx`, `features/invoices/InvoiceList.tsx`,
  `lib/router.ts`, `app/App.tsx` and the existing shell. Use the supplied private
  diagram through the approved shared location. The owner approved exactly five primary destinations
  on 2026-12-09 in this order **Home, Invoices, Templates, Automation, Clients**.
  Add the typed `#automation` route and preserve browser history, deep links, route
  ownership and transition direction. Reuse Automation Studio from the primary route
  and link or redirect the previous Settings route without a loop.
- [ ] Use the existing icon-first shell and tokens in `router.ts`, `Shell.tsx`,
  `App.tsx`, `styles/shell.css` and `SoftIcons.tsx`. Derive the dock columns and
  sliding indicator from the tab count. Preserve the centered glass, accessible names,
  animation, haptics, safe areas, account/search/settings, and Aries composer. Update
  `apps/apple/Vayad/RootView.swift`; Android uses the Capacitor navigation and needs
  verified native back behavior. Update acceptance in both themes at 320, 390, 430, 834,
  and 1440 pixels, landscape, split screen, text scaling, reduced motion/transparency,
  keyboard, and direct entry from Settings. Capture actual runtime evidence.
- [ ] Initialize a new rule from `GET /api/v1/automation/group-collection/template` and
  render four offsets (−3, 0, 7, 30) in the rule's IANA zone. Preserve the behavior of
  existing saved custom rules. For owner/admin preview call
  `POST /api/v1/automation/group-collection/preview` with the active workspace's
  `X-Vayad-Workspace` header and verified bearer session. A dry run can send
  `{"as_of":"2026-12-08","all_folders":true,"all_clients":true,"limit":25}`
  only after those choices are explicit. Keep the preview inputs fixed when the response
  supplies `next_after` and send that value as `after`. Preserve an empty
  `{"items":[],"next_after":null}` as a valid result. Provide confirmation, loading,
  bounded pagination, 401/403, stale workspace and missing storage states.
- [ ] Load `GET /api/v1/automation/clients/{client_id}/collection-profile` on the
  business client page using the same business session. Treat `next_before` as an
  opaque string, pass it through as `before`, and use the typed checkpoint and the
  server currency for original and outstanding amounts. Distinguish “No recorded reply”
  from confirmed delivery. Draw 7- and 30-day markers only from matching records.
  Add visible explanation of verified payment and reply suppression without inferring
  either from preview entries, bank information or support messages.
- [ ] Use the existing workspace-filtered folder/group relations in #24 with the user's
  bearer session, keeping permitted manager actions distinct from member read-only state.
  Consume the [durable drafts, overview and control contract](group-invoice-collection.md#backend-contract)
  from PR #24. Editor state, saved revisions, active revision, observed delivery and
  verified settlement are separate. Treat sandbox approval as scheduled execution.
  Keep real connected-channel actions and SMS activation gated by verified capabilities.
- [ ] Follow the two owner reference diagrams for the service boundary and sequence
  from folders through settlement or escalation. Keep "recorded reply", "payment claimed",
  "partially paid" and "verified paid" separate on the canvas and client timeline.
  A successful sandbox settlement can close the balance and stop future reminders;
  ambiguous provider or delivery outcomes still require review. Use approved tokens,
  simple connecting lines and non-gradient nodes in both themes.
  Mock returned API and provider states in `autopilot.spec.ts` and
  `workspace.spec.ts`. Cover 0, 1 and several results, pagination, reassignment,
  keyboard setup, DST, role denial and switching workspaces. Add matching SwiftUI and
  Android shell interactions after the shared contract is available.

## P1/P2 — Invoice actions, Home and Premium

- [ ] In `InvoicePaper.tsx`, `InvoiceDetail.tsx`, `InvoiceEditor.tsx`, `TemplateLibrary.tsx`
  and `features/design/PremiumInvoice.tsx`, keep the existing browser print path. Verify
  50 lines, Unicode, page breaks, the approved logo, discounts, inclusive and exclusive
  taxes, the authoritative preview total, and an accurate provisional label. Enable
  native PDF file share against the [complete-draft PDF contract](complete-draft-handoff.md#complete-draft-pdf-download).
  Send canonical `DraftContent` through `exportDraftPdf`, verify the PDF response, and retain
  browser print for custom vectors or supported browser-only scripts. Use a safe file name
  and expire any native temporary file after sharing.
- [ ] In `InvoiceDetail.tsx` and sharing surfaces, consume payment statuses and balances
  from the accepted ledger and use only an invoice-bound server-provided QR destination
  once the [sandbox portal contract](collection-worker.md#sandbox-payment-portal-contract)
  and recipient access have passed acceptance. Read the token only from the URL
  fragment and send it in a typed lookup body. Keep the link out of analytics,
  search and device caches. Cover expired or revoked links, processing, failure, partial
  payment, settlement, refund and dispute. A redirect, scan or uploaded receipt cannot
  change the paid indicator. Preserve draft-only behavior until capability acceptance.
- [ ] In `features/home/Home.tsx`, keep sample data labelled and retain the honest account
  empty state until the `personal_summary_configured` capability is enabled. Integrate the
  [personal summary API](complete-draft-handoff.md#personal-home-summary) using the current
  personal session. Format amounts by currency, label the aggregates as provisional draft
  totals, and clear cached data at account changes. In
  `features/premium/Premium.tsx` and `TemplateLibrary.tsx`, retain preview-only
  presentation. Enable purchases, restore or premium actions only after CX1 and CX6
  supply the verified server contract and approved plans and copy. Never infer entitlement
  from app preferences, app store return URL or an unchecked receipt. Keep Settings
  support and privacy links reachable even when billing is unavailable.
- [ ] Run `print-estimate.spec.ts`, `workspace-tools.spec.ts`, `templates.spec.ts`,
  `premium.spec.ts`, `accessibility-sweep.spec.ts` and release visual tests. Test
  suitable touch targets, focus and screen-reader names, reduced motion, tab order, zoom,
  long localized labels and safe areas. Capture actual browser and device screenshots with
  synthetic content, and keep private reference material out of GitHub.

## Gmail and Outlook availability

The [private credential foundation](collection-worker.md#private-mail-credentials)
does not expose a browser credential or OAuth token contract. Keep provider
actions disabled until the approved backend publishes connect, reconnect
and disconnect endpoints with verified identity and capability mapping.
An unconfirmed refresh needs review and new provider consent. The browser
must never retry or carry the provider grant itself.

## Evidence and pull requests

- [ ] Use `npm run typecheck`, `npm run build` and the affected Playwright specs, then
  run full browser CI. Compare the phone, tablet, desktop and supported native sizes with
  the checked-in visual criteria. Register screenshots, performance and accessibility
  observations against the commit tested. Preserve exact-head CI output and request a
  separate visual and security reviewers who did not implement the changes.
- [ ] Commit coherent changes locally. Check publication authorization, branch and CI triggers before any remote update. Keep the [Codex queue](codex-handoff.md) and
  [work record](claude-completion-record.md) current. Release approvals
  and acceptance are separate for draft web, full financial web, Apple and Android.
  Ship no feature activation, hosted migration, signing or production promotion from this handoff.

All 24 PR descriptions and states were inventoried for this handoff. Historical PRs
[#1](https://github.com/nasrinaiv0/vayad/pull/1),
[#2](https://github.com/nasrinaiv0/vayad/pull/2),
[#3](https://github.com/nasrinaiv0/vayad/pull/3),
[#4](https://github.com/nasrinaiv0/vayad/pull/4) and
[#12](https://github.com/nasrinaiv0/vayad/pull/12) carry architecture and ownership.
[#5](https://github.com/nasrinaiv0/vayad/pull/5),
[#6](https://github.com/nasrinaiv0/vayad/pull/6),
[#7](https://github.com/nasrinaiv0/vayad/pull/7),
[#8](https://github.com/nasrinaiv0/vayad/pull/8),
[#9](https://github.com/nasrinaiv0/vayad/pull/9) and
[#10](https://github.com/nasrinaiv0/vayad/pull/10) carry assets, invoice foundations and the shell.
[#11](https://github.com/nasrinaiv0/vayad/pull/11),
[#13](https://github.com/nasrinaiv0/vayad/pull/13),
[#14](https://github.com/nasrinaiv0/vayad/pull/14),
[#15](https://github.com/nasrinaiv0/vayad/pull/15),
[#16](https://github.com/nasrinaiv0/vayad/pull/16),
[#17](https://github.com/nasrinaiv0/vayad/pull/17),
[#18](https://github.com/nasrinaiv0/vayad/pull/18) and
[#19](https://github.com/nasrinaiv0/vayad/pull/19) carry Autopilot, native setup, ledger,
Settings, sign-in, issuance and backend controls. They are already merged, as is
[the consolidated #20](https://github.com/nasrinaiv0/vayad/pull/20).
[#21](https://github.com/nasrinaiv0/vayad/pull/21) is workflow memory.
[#22](https://github.com/nasrinaiv0/vayad/pull/22) remains the active frontend draft.
[#23](https://github.com/nasrinaiv0/vayad/pull/23) is reference-only for draft recovery.
[#24](https://github.com/nasrinaiv0/vayad/pull/24) is the group backend draft.

## Automation node editor dialogs — owner decision 2026-12-09

Every workflow box in the supplied Group Automation diagram opens its own
centered, in-app dialog on click, tap, or keyboard activation. Use the existing
Vayad dialog component and tokens. Keep the selected box visible when the
dialog closes and return focus to its trigger. Use a native sheet or dialog
with equivalent focus and back behavior on Apple and Capacitor. Preserve the
existing Studio and five-destination contract.

| Node | Dialog contents |
| --- | --- |
| Invoice folders | Choose one or more existing folders, or explicitly choose all. Display selection by name and retain workspace-scoped IDs. |
| Find invoices due in three days | Edit the supported local run time, IANA time zone and policy. Keep the approved three-day discovery window visible. Preview the resulting dates with server calculations. |
| Choose clients | Select individual clients, existing groups, or all clients. Show the server preview without duplicating invoices matched by multiple groups. |
| Send invoice and reminder boxes | Edit authorized action, schedule time and branch options. Bind channel, recipients, templates, attachments and fallback fields to available provider contracts. Keep unavailable actions visibly disabled. |
| Record transaction and profile updates | Show saved timeline records and separate day-7 and day-30 checkpoint evidence. Expose a write only when the selected workspace role and API authorize it. |
| Paid or responded? | Edit permitted branch conditions and show the facts used. Display verified settlement, payment claim, recorded reply and no recorded reply as distinct results. |
| No response after three attempts? | Present the due-date, day-7 and day-30 attempt policy, the excluded courtesy send and the verified-owner-phone requirement. Gate SMS on explicit policy confirmation and approved capabilities. |
| Finish | Show the applicable completion condition, pending review and preserved execution history. |

Use keyboard-reachable node buttons with descriptive names, a clear dialog title,
focus trapping, Escape or platform Back, suitable touch targets, and scrollable
dialog contents for small screens and text scaling. Give editable dialogs Save
and Cancel actions. Save through the typed draft revision contract, preserve
local edits on a 409, and show the committed revision. An edit to an active
workflow prepares a new revision for explicit approval. Authoritative payment and
delivery records remain system-derived. A read-only node still opens its details
dialog. Verify cancellation, return focus, keyboard operation, mobile scrolling
above the composer, safe areas and both themes with actual screenshots.

## December 9 master remediation follow-up

The scheduler, quota recovery and collection monitoring update uses existing
public API contracts. Use the current branch for complete
save/reopen, download and native PDF sharing, personal Home summary, and the
five-destination Group Collection Studio with editable node dialogs. Preserve
draft and provider-off states until their server capabilities are approved.
The collection monitor credential and private heartbeat stay in operations.
Independent visual review remains outstanding. See the [release checklist](master-release-checklist.md).
