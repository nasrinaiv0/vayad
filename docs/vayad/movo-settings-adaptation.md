# MOVO → Vayad Settings adaptation

Original PR #32 design notes. The reference captures below predate the account, weather and plan integration on 16 December.

## MOVO reference

- Commit: `9996ee3842cc33e59e78c07f5962aac86522ca11` (`git ls-remote … HEAD`, no content fetched).
- Access: `gh api` was denied for MOVO, and `add_repo` could only offer a clone, which the task forbids. Individual files were read with HTTPS GET requests to `raw.githubusercontent.com` pinned to the SHA above. Nothing was cloned, archived, branched or written. The two raw copies used for line-range reading live only in the session scratchpad, outside the Vayad tree.

### Ranges inspected

| File | Lines | What it shows |
| --- | --- | --- |
| `src/screens/Settings.js` | 37–65 | `applyTheme`, `ThemePicker`: theme as a visual radiogroup of art tiles |
| | 100–114 | `Row`: one icon + title + helper + trailing control row, reused everywhere |
| | 546–566 | `TextSettings`: font tiles, size slider with live sample, inline "Reset text" |
| | 567–622 | `Appearance`: one page holding theme, glass (with preview), text, display and layout |
| | 623–659 | `NotificationSettings`: channels, categories; unsupported channels disabled with a reason |
| `src/lib/ownerPreferences.js` | 1–83 | Device vs per-owner preference scopes, verified writes, never inferring an owner |
| `src/App.css` | 291–310, 408–414, 441–458, 468–488 | row, theme-segment, slider and glass-preview selectors |

Not inspected: `src/App.js`, `src/App.test.js`, `src/lib/ownerPreferences.test.js`. Reading the rest of `Settings.js` (sheets, lock, usage, scenery) was unnecessary: they are MOVO finance features.

### Patterns inherited, and why

- **One Appearance page, not six.** MOVO groups theme, glass, text and display under one screen with a live preview. Vayad had Theme, Liquid Glass, Motion, Text, Corners and Layout as separate pages, one of which (Layout) was only two links.
- **Visual theme tiles** with a selected check, instead of a text-only segmented control.
- **Disabled-with-reason for unsupported features.** MOVO shows "Movo does not send email yet." Vayad does the same for push and email, and shows no toggle at all.
- **Scope awareness.** MOVO separates device settings from owner settings. Vayad's preferences are device-local only, so each block carries a "This device / Your account / Business workspace" badge rather than faking account sync.
- **Not copied:** accents, scenery, home hero, plan-gated mascots, stickers, wallet/currency finance settings, quiet hours (Vayad sends no device alerts, so the control would be decorative).

## Classification of the original Settings entries

| Entry | State before | Outcome |
| --- | --- | --- |
| Theme, Liquid Glass, Motion & sound, Text size & font, Corner style | Functional, but five separate pages | Merged into **Appearance** |
| Display & layout | Placeholder (text and two links) | Replaced by a real **Display density** control inside Appearance |
| Country/region, Language, Home currency | Functional, three pages | Merged into **Language & region**; added **Date format** |
| Default invoice template | Placeholder (one button) | Block in **Invoice defaults** (links to Templates; no stored default exists yet) |
| Invoice numbering, Tax & discounts | Read-only facts | Kept as honest facts in **Invoice defaults** |
| Payment terms, Branding & logo, Payment methods | Functional, three pages | Merged into **Invoice defaults** |
| Show outstanding balances, Default date range | Functional, split across index and a page | Merged into **Invoice defaults → Invoice list** |
| Push, Email notifications | Disabled toggles shown as rows | Shown as "Unavailable" rows with the reason |
| In-app alerts, Payment reminders | Index toggles | Moved into **Notifications**; added **Overdue invoice alerts** |
| App lock, Face ID / Fingerprint | Placeholder rows on the index | Moved into the Privacy & security page as "Unavailable · requires the mobile app" |
| AI data sharing | Duplicate of AI preferences (same panel) | Removed; reachable from Privacy & security |
| Cloud sync, Offline access, Storage, Backup, Import & Export, Clear records | Functional, six pages | Merged into **Data & storage**; added **Reset preferences** |
| Contact support, Report a problem, Service status, Licenses | Functional, four pages | Merged into **Support & about**; added an About block |
| Profile, Business profiles, Plan & Usage, Connected Accounts, Two-factor, Active sessions, Delete account, Recurring, Automated reminders, Automation history, AI preferences, legal documents | Functional | Unchanged (they have their own workflows) |

## Information architecture

Before: 10 groups, 51 index rows. After: 7 groups, 23 index rows.

```
Account            Profile · Business profiles · Business details & invoice design · Plan & Usage · Connected Accounts
Preferences        Appearance · Language & region · Notifications
Invoices           Invoice defaults
Automation & AI    Recurring invoices · Automated reminders · Automation history · AI preferences
Security & Privacy Privacy & security · Two-factor authentication · Active sessions · Delete Account
Data & Storage     Data & storage
Help & About       Help Center · Support & about · Terms · Privacy Policy · Data retention policy
```

### Deep links

`PANEL_ALIAS` in `settingsCatalog.ts` maps every merged id (`theme`, `glass`, `motion`, `text`, `corners`, `layout`, `region`, `language`, `currency`, `template`, `terms`, `numbering`, `tax`, `branding`, `methods`, `range`, `sync`, `offline`, `storage`, `export`, `backup`, `clear`, `contact`, `report`, `status`, `licenses`) to its parent. The old URL opens the parent, scrolls the matching block into view and moves focus to its heading. Existing routes and the router are unchanged. Settings search still finds merged pages by their old names through each row's `keywords`.

## What was implemented

New preferences (device-local, same `vayad.preferences` key, validated on read, defaults backward compatible):

- `density` (`comfortable` | `compact`): sets `data-density` on `<html>`; tightens spacing tokens and row heights, never the 44 px touch target.
- `dateFormat` (`auto` | `dmy` | `mdy` | `ymd`): `formatDate` in `lib/format.ts` applies it to every calendar date the app renders.
- `overdueAlerts`: gates the overdue row in Home's Follow-ups card.

New or reshaped components in `apps/web/src/features/settings/`: `AppearancePanel`, `RegionPanel`, `NotificationsPanel`, `InvoiceDefaults`, `DataPanels` (Data & storage, Reset preferences), `SupportPanels` (Support & about), `SettingsParts` (shared `Choice`, `Info`, `Block`, `ToggleRow`, `LinkRow`, scope badge), plus `ProviderPanels` and `DraftBranding` extracted unchanged from `Settings.tsx`, which dropped from 580 to 210 lines.

Behaviour checked for each new or changed control: default, persisted value after reload, application-wide effect (`data-*` attribute or rendered output), reset, keyboard and screen-reader name, disabled state with reason.

## Preserved

All storage keys, the existing preference shape, draft handling, business profiles, Gmail/Outlook provider pages, payment-provider status, automation studio, recurring drafts, privacy requests, MFA, sessions, policies and every API call are untouched. `resetPreferences`, `ClearData`, `DraftBackup` and the exports were moved, not rewritten. MOVO and every remote were not touched. Nothing is committed.

## Test results (actually run, 15 Dec 2026, Chromium via Playwright, local demo API)

- `tsc --noEmit`: pass.
- `vite build`: pass (existing "module level directive" warning only). `npm run build` was not used so that `prepare-branding.py` could not rewrite tracked assets.
- Full Playwright suite before the final two fixes: 280 of 283 passed. The three failures were my changes colliding with existing tests: two global-search tests that expect a single result (new keywords `overdue` and `reminders` created a second match, removed) and one test that clicked a `Theme` row (now `Appearance`, test updated). Afterwards the affected files were re-run: `customer-journeys`, `header-navigation` and the search/legacy/index cases of the new spec, 16 of 16 passed. **The complete suite was not re-run after those last two fixes.**
- New `settings-consolidation.spec.ts`: index grouping, search by old name, seven legacy links, appearance persistence and reset, date format, notification gating of Home, reset preferences, no horizontal overflow on all seven consolidated pages at 320/375/390/430/768/1024/1440 px in light and dark, and axe WCAG 2.2 AA at 390 px in light and dark.
- Three existing tests were edited for the deliberate IA change (`settings.spec.ts` outstanding toggle location, `settings-layout.spec.ts` jump chip, `header-navigation.spec.ts` row name). Assertions about behaviour were kept.
- Not tested: real devices, iOS/Android native shells, Safari/Firefox, signed-in cloud flows beyond the existing mocked specs, and visual regression against the original design references.

## Screenshots

Real runtime captures in `docs/vayad/movo-settings-screenshots/` (not design originals): index 390 light and 1440 dark; Appearance 320 light, 390 light and dark, 1440 light; Notifications 390 light; Invoice defaults 390 dark; Data & storage 390 light.

## Remaining limitations and dependencies

- **Preferences are device-local.** No server-side user or workspace preference store exists. Syncing theme or formats across devices needs a typed API and storage owned by Codex; the scope badges are accurate until then.
- **Default invoice template** has no stored setting; the block links to Templates. A real default needs a draft-model field and Codex-owned persistence.
- **Default reminder intervals, escalation, delivery channels and client-response/payment/automation alerts** are not exposed. Automation runs in preview-only mode and there is no verified provider event feed. They remain in the Automation view, and the Notifications page says so.
- **Number formatting, time zone, "Clear cached data", storage quota, app version, MFA/session changes, data-permission toggles and AI usage statistics**: no number-format or time-zone preference exists (numbers follow the formatting language; time zones come from each workspace), the app has no service-worker cache, and no build version is published. None is shown as a control.
- **Invoice numbering, tax and discounts** stay read-only facts; issuance, numbering and VAT/BIR rules are server-side and need qualified review.
- Independent review (separate reviewer per `CLAUDE.md`) has not happened.
