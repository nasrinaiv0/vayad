# Vayad change map

[Resume work](continue.md) · [Missing work and owners](next-agent.md) · [Reproduce the checks](verification-2026-12-21.md) · [Account rules](account-release.md) · [Group collection contracts](group-invoice-collection.md)

This is a map of the product decisions and implementation through the December 22 source checkpoints. The final behavior in each section takes precedence over the earlier history below it. Feature names describe the product scope. A preview, a paid plan or a green check alone cannot enable a live service.

**26 December 2026.** Vayad calls an invoice an invoice, with its own number, title and state. [What an invoice is today](invoice-workflows.md#what-an-invoice-is-today) goes before anything below that says "draft" or "estimate". Reminders start for real: the person chooses the invoices, and sends each reminder when it is ready.

## 22 December · Draft calculation and review

[Source 2ac2011](https://github.com/nasrinaiv0/vayad/commit/2ac201120c8c0e648ae3fce22ac731017cc61a49) follows the Android lockfile correction at `4ae85e7`. [Invoice input and totals](../../apps/web/src/lib/draft.tsx), [assistant proposal](../../apps/web/src/features/assistant/AssistantDialog.tsx), [cloud response](../../apps/web/src/lib/cloudDrafts.ts) and [Apple amounts](../../apps/apple/Vayad/Core/Money.swift) reject malformed results. [Currency selection](../../apps/apple/Vayad/Features/DraftCurrencyPicker.swift) covers the bundled draft scales. [Browser tests](../../apps/web/tests/totals-contract.spec.ts), [Apple tests](../../apps/apple/VayadTests/MoneyTests.swift) and [API tests](../../services/api/tests/test_invoice.py) cover the contract. See [remaining work](next-agent.md) for share-time authorization, localized line entry, reconciliation tests and release gates.

## Account and invoice boundaries

| Area | Behavior to preserve | Code and regression checks |
| --- | --- | --- |
| Welcome and access | Public welcome, help, policies and read-only templates. Choosing a design, a bookmark, new invoice or the editor requires a verified, non-anonymous account. An earlier unsigned installation can remove old records with confirmation without opening an invoice. Keep sample identities and invoices in test fixtures only. | `apps/web/src/main.tsx`, `features/landing/`, `features/account/DeviceGate.tsx`, `apps/apple/Vayad/VayadApp.swift`, `local-entry.spec.ts` |
| Sign-in and logout | Check the active identity, expiry and available session record. A rejected sign-in returns a usable form. Account deletion retries stay in existing-account mode. On logout, Back, restore, tab changes or an expired session, lock private content and reject stale async results. Device slot metadata cannot restore a session. | Web `features/account/{privateWorkspace,signInReturn,deviceAccounts}.ts`, `utils/supabase/client.ts`, Apple `Core/AccountService.swift`, `session-validity.spec.ts`, `sign-in-return.spec.ts` |
| Accounts and plans | Free has one account slot per installation, local personal records and Standard PDF downloads. Monthly and annual subscribers can use up to three separately authenticated identities. Free excludes sharing, premium output, automation, Aries AI, paid support, business profiles, cloud storage and archives. Help, privacy, security and deletion stay accessible. | `lib/entitlement.ts`, `features/premium/Premium.tsx`, `services/api/settings_policy.py`, `plans-and-device.spec.ts`. The server decides access. A comparison or local preference grants nothing. |
| Saved records and printing | Recheck owner, grant, revision and access at output. Abandon stale saves, print dialogs, exports and file selections after logout, reset or account changes. Preserve older design references and records under quota pressure. Free output uses Standard (`VAY-001`). | `lib/{deviceRecords,personalRecords}.ts`, `features/invoices/DraftPdfDownload.tsx`, Apple `Core/Stores.swift`, `Features/InvoicePDF.swift`, `services/api/{draft_snapshots,templates}.py`, `device-records.spec.ts` |
| Calculations and import | Keep exact totals and financial state on the service. CSV, Excel and paste go through mapping and review. A file or preview cannot silently alter a signed total. The reminders of a saved invoice are messages the person sends. A recurring invoice does not send itself. | `features/invoices/lineImport/`, `features/automation/InvoiceSchedule.tsx`, `services/api/tests/test_complete_draft_pdf.py`, `line-import.spec.ts`, `template-automation.spec.ts` |

Web paths above and below are relative to `apps/web/src/`. Browser specs live in `apps/web/tests/`. Apple feature and core paths are relative to `apps/apple/Vayad/`.

## Experience and accessibility

- **Setup.** Show one step and point to its control. Speak fixed instructions only after opt-in. Keep names, addresses and payment entries out of speech. The signed-in personal flow covers sender, currency and terms. Preserve text guidance when speech is unavailable. The signed-in confirmation uses the center of the setup header for 1.4 seconds. Keep one fox, visible controls and a single status. Never replay it over Home after Skip. See `features/onboarding/{StepGuide,DeviceSetup,Onboarding}.tsx`.
- **Navigation.** Back returns to the screen that opened a sheet. Keep the back chevron clear of a circular fill and default browser border, leave keyboard focus visible, hide scrollbar chrome while retaining scrolling and keep touch targets usable. Preserve Home, Invoices, Templates, Automation, Clients, flat selection, glass refraction and hold-to-zoom. Check `shell/{Shell.tsx,useDockScrub.ts}`, `lib/router.ts`, `styles/`, `components/ui/`, `header-navigation.spec.ts` and `dock-scrub.spec.ts`.
- **Plans and templates.** Compare Free with monthly or annual access. The Compare plans button has no trailing arrow. Keep all eight locked Premium previews visible, desaturated, with a small flat lock beside the word Premium. The public blank collection comes from `contracts/templates/premium-collection.json`. The service and packaged Android gallery share those definitions. Preview visibility is independent of permission to use a design.
- **Brand and motion.** Keep the original fold and gold shadow. The in-app mark is transparent with a black plane in light mode and a light plane in dark mode. Keep the white field on launcher icons and the favicon. Use `components/ui/{BrandMark.tsx,brandPlane.ts,FoxChase.tsx,fox-chase.css}` and Apple `Shared/{VayadMark,FoxFlight}.swift`. The orange fox wears yellow and black. Maintain clearance on hero and compact sheets. Check `branding.spec.ts`, `dispatch-motion.spec.ts` and `FoxFlightTests.swift`.
- **Weather.** `features/weather/Weather.tsx` uses page-lifetime consent. Round coordinates to one decimal place, request the forecast only after permission, and fall back to the default background on denial or failure. Keep location out of stored account records. Verify `return-weather.spec.ts` and reduced motion.
- **Android.** The installed Capacitor shell uses the Keystore and system picker. Preserve safe placement below system bars and readable preview scale. It supports email-code authentication. The offline gallery still requires sign-in before drafting. Review `apps/android/scripts/`, `apps/android/android/app/src/main/` and `apps/web/src/utils/android.ts`.
- **Apple.** Keep the approved API origin, non-anonymous grant and absolute deadline through MFA, resume, workspace calls and PDF serialization. Preserve app lock coverage of public sheets, the privacy center and platform-native navigation. Review `apps/apple/Vayad/{Core,Features,Shared}/` and [native acceptance](native-acceptance.md).

## Automation and orchestration

| Stage | Source of truth | Important boundary |
| --- | --- | --- |
| Select | `features/automation/{AutomationStudio,GroupCollection,CollectionMap,ScopePicker}.tsx` | The dotted canvas branches from folders to dates and clients. Keep boxes editable in sheets. Resolve duplicate names, preserve selections across pages and keep invoice previews inside the viewport. |
| Configure | `RuleStep.tsx`, `ruleModel.ts`, `ruleValidation.ts` | Keep plain-language choices, centered Add condition, timing feedback and explicit fallback actions. The editor caps rules at 12 steps, 6 clauses per step and 24 checks. Validate again on the service. |
| Preview | `WorkflowPreview.tsx`, `Matches.tsx`, `forecast.ts`, `services/api/{automation,collection_decisions}.py` | Resolve due date −3, 0, +7, +30 in the rule's IANA zone. Apply business days, quiet hours, spacing, caps, missed runs and recorded facts. A dry run cannot enroll, mark paid or dispatch. Show eligible branches only and support static motion preferences. |
| Approve and control | `ApprovalReview.tsx`, `WorkspaceControls.tsx`, `services/api/group_workflow.py`, `readGroupApproval` in the OpenAPI contract | Separate approved revision from latest draft. Managers inspect exact scope, sender, timings, actions and earlier enrollments. Revalidate on resume. Changed approvals require another review. Stopped, paused and active have different meanings. |
| Discover and audit | `services/api/{group_discovery,group_settlement}.py`, `CollectionHistory.tsx`, [worker guide](collection-worker.md) | Preserve bounded discovery, idempotency, payment and reply holds, reassignment checks and restart recovery. A browser animation cannot prove that a message was delivered or money moved. |
| Apple preview | [#44 implementation and test guide](https://github.com/nasrinaiv0/vayad/blob/6710c1a6597f9d770f162840dbbbd8a5e452a601/docs/vayad/apple-reminders.md) | The personal simulation is separate from manager operations. Unblocked email actions alone light date arms. Paid, review and date-only states never show an eligible send. Preserve a dispute or proof reason while editing a balance. Show an as-of time and support refresh. |

The merged approval reader is in `supabase/migrations/20261220191500_collection_approval_snapshot.sql`. The group resume review check is in `supabase/migrations/20261222110000_collection_group_resume_review.sql`. The manual hold inside a paused group is in `supabase/migrations/20261222123000_collection_manual_hold_in_group.sql`. Keep all 42 tracked migration files immutable. Use [the forward preflight](../../supabase/operations/forward-migration-preflight.sql), [migration digests](../../supabase/operations/migrations.sha256) and [the SQL approval test](../../supabase/tests/collection-approval.sql) only in the appropriate authorized environment. Neither #43 nor #44 adds a migration at these source checkpoints. #45 adds the last two.

## History by checkpoint

Follow a commit with `git show --stat <sha>` and `git show <sha> -- <path>`. The tables cover the first-parent changes on each branch. Each PR's Files changed view contains the complete file-level diff. Merge commits may include work from other branches.

| Earlier merged PRs | What the integration retained |
| --- | --- |
| [#30](https://github.com/nasrinaiv0/vayad/pull/30), [#31](https://github.com/nasrinaiv0/vayad/pull/31), [#32](https://github.com/nasrinaiv0/vayad/pull/32) | Rimless glass and refraction, import review fixes and grouped Settings pages. |
| [#33](https://github.com/nasrinaiv0/vayad/pull/33), [#34](https://github.com/nasrinaiv0/vayad/pull/34) | Verified accounts, walkthrough, plans, fox motion, automation, authorized calculations, the paid draft archive and account recovery. |
| [#35](https://github.com/nasrinaiv0/vayad/pull/35), [#36](https://github.com/nasrinaiv0/vayad/pull/36) | Paid workspace controls, missed-run holds, migration rehearsal, release provenance and mail identity checks. |
| [#37](https://github.com/nasrinaiv0/vayad/pull/37), [#38](https://github.com/nasrinaiv0/vayad/pull/38), [#39](https://github.com/nasrinaiv0/vayad/pull/39) | Ambiguous account and mail returns, isolated Play subscription checks, vault failure recovery and mailbox identity. |
| [#40](https://github.com/nasrinaiv0/vayad/pull/40), [#41](https://github.com/nasrinaiv0/vayad/pull/41) | Responsive entry, motion, deletion, collection history and per-invoice traces. #43 supersedes unsigned draft entry. |

### Merged automation · PR #42

| Commits | Scope |
| --- | --- |
| `98aed46` | Contain invoice previews and preserve keyboard focus on touch-friendly file inputs. |
| `0c9e465`, `ab0b975` | Read and inspect the approved schedule independently, including the migration and resume guard. |
| `4cdd15c`, `9764895`, `100be97` | Preserve paged scope choices, validate nested rules, count possible sends and explain timing conflicts. |
| `25c2abb`, `ee23ab8`, `3ede990`, `595d685` | Integrate compact Settings, rehearse the full 009 upgrade, clarify resume scope, refresh stale approvals and distinguish paused, stopped and active reviews. |

### Signed-in mobile and web · PR #43

| Commits | Scope |
| --- | --- |
| `930cff6`, `0ac855b`, `0a27b5c`, `4b1eeac`, `1267416` | Separate privacy and export controls, pin builders and simulator selection, enlarge the original launcher artwork and remove sample invoice data. |
| `d52b1be`, `808a94e`, `abbbd24`, `787308c` | Gate drafts on every platform, align public notices and Help, integrate #42 and exercise Apple privacy screens. |
| `6b33bac`, `9c92d76`, `25e215e` | Invalidate cross-tab stale saves and exports, remove the in-app logo tile and recheck record ownership before handing off PDFs or personal data. |
| `9e5f844`, `cb10d31`, `c3a697e`, `201f157` | Handle expired, anonymous or unreadable sessions, cross-window export cancellation, storage exhaustion and Standard-only Free downloads. |
| `cad5a91`, `e7a5380`, `345412b`, `ff48a41` | Verify packaged account settings, remove unsigned authoring, recover rejected sign-ins and capture fresh Android screen state. |
| `01db08e`, `c4b605f`, `8deb7c9`, `6e02710` | Pin Apple account transport, clear Android system bars, protect deletion retries and invalidate delayed Premium prints. |
| `c24f92b`, `acce64f`, `2f51fb7`, `a96e526` | Remove the gallery back-button border, enforce account deadlines, align fox and plane trajectories and verify the packaged gallery with network isolation. |
| `6342b86`, `6ebacf2` | Add the continuation guide, change history, reproducible verification and ownership instructions. |
| `93922e9` | Handle authenticated read rejection during refresh. Bind the Apple provider response to one authorization attempt. Preserve logout warnings and lock private data on denial. |
| `f9a135b` | Reconcile the local header fix with the new account flow. Test progress, early exit and email input during code verification. |
| `96a77a7` and the Android build follow-up | Document the integration rehearsal. Override the CLI’s transitive `plist` in `apps/android/package.json` and its lock without changing Capacitor or the runtime. See the [toolchain checks](../../apps/android/README.md). |

### Apple personal preview · PR #44

| Commits | Scope |
| --- | --- |
| `91edc54`, `a77e068`, `ac3442b` | Encode the template and selected payment facts, connect the editable map and reject missing holds or impossible send counts. |
| `0aa2a47`, `44d61d9` | Fix the map, amount entry and refresh behavior. Check the Swift and Python contract on public PRs and record the compiler evidence. |
| `6ff6f90` | Refresh the draft from main so the 009 upgrade test includes #42’s approval fixture. Keep the PR limited to its 11 intended files. |
| `6710c1a` | Preserve exact minor units at the scale supplied by the calculation currency. The [handover](next-agent.md) explains the picker and catalog limitations. |

The implementation owner is Codex. Review status and outstanding limits are in the [verification guide](verification-2026-12-21.md). Use later commits and PR evidence to supersede this dated snapshot.
