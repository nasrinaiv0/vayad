# One Vayad: design and build contract

Owner requests, 25 December 2026. This page is the shared contract for the web app, the Android app
(the same web bundle) and the iPhone and iPad app. It says what each part looks like, who builds it
and which rules nobody may break. The findings behind it are in the audit of 24 and 25 December.

**Changed on 26 December:** where this page says "draft", people read "invoice". See [real invoices](2026-12-26-real-invoices-design.md).

## What the owner asked for

1. Easier to use everywhere, with a visible **Back** on every inner screen, sheet and dialog, and a redesigned header.
2. An automation map that can be extended with **plus** buttons, like n8n.
3. An introduction film whose light stops at each circle and fills it, with a better automation scene and a female narrator.
4. Settings in clear sections with softer content: security and privacy, data and cloud, help, terms, policies and deletion.
5. Premium invoices where the logo's colours and shape are part of the design, every block has one place, and the total is twice the size of the item amounts.
6. Up to three payment methods or QR codes with Premium, stacked in one vertical column. Owners can customise their invoice template.
7. Aries as the overall assistant, in one redesigned window for chatting and brainstorming. Aries also suggests terms and policies, each with **Use this**.
8. Invoice templates that scroll left and right, each with **Use this**.
9. Automation that reaches clients on more channels than email.
10. The iPhone and iPad app follows the Android app: same interface, same icons, same features.
11. Compliance with the App Store, Google Play and privacy laws, and legal documents that say what the app does.

"Super addictive" means useful enough to come back to: quick starts, clear progress and good feedback. Never streaks,
guilt, false urgency, hidden costs, pre-ticked consent or a harder way out than in.

## The look

| | Light | Dark |
| --- | --- | --- |
| Page `--canvas` | `#f4f4f4` | `#000000` |
| Card `--surface` | `#ffffff` | `#111111` |
| Raised `--surface-2` | `#ebebeb` | `#1b1b1b` |
| Text `--text`, quiet text `--muted` | `#0a0a0a`, `#616161` | `#f5f5f5`, `#9e9e9e` |
| One accent `--accent` with `--on-accent` | `#f2ea4e`, `#1c1a03` | `#f2ea4e`, `#1c1a03` |

- Flat surfaces. No gradients, glows, coloured shadows, skies or light rays. Only the header, the bottom bar, the message bar and open menus are glass.
- Nunito. Headings are tight; numbers use equal-width digits.
- Spacing in steps of 4 and 8. Card radius 22, padding 16, an inner radius is the outer radius minus the padding.
- One main button per screen or card. Rare actions go in one `…` menu.
- Icons are the ones in `SoftIcons.tsx`, `ActionIcons.tsx`, `AriesBotIcon.tsx` and lucide's plain outlines. **Never** `Sparkles`, `Star`, `Crown`, `Wand`, `Gem`, `Zap`, `BadgeCheck` or an emoji. Aries has its own mark, `AriesGlyph`.
- Motion moves only `transform`, `opacity` and `clip-path`, answers a tap, can be interrupted and becomes a short fade with reduced motion.
- Every screen has loading (a skeleton of the same size), empty (one sentence and one action), error (what happened and a way to retry) and offline states.
- Touch targets are at least 44 by 44. Nothing scrolls sideways at 320 px, except a carousel.
- Words are plain, short and in sentence case. No exclamation marks, no jargon, no apology, no promise the app can't keep.

## Moving around

- **Main pages** (Home, Invoices, Templates, Automation, Clients): the avatar on the left, then search, bell and gear in one capsule on the right. The page's large title scrolls away and a small title fades into the header.
- **Inner pages** (invoice editor, invoice, client, every settings page, help, setup, Premium): `PageBar` with `BackButton` (an arrow and the word **Back**), the title and at most one action.
- Back returns to the page this one was opened from. `navigate()` records it, `backLabel(fallback)` names it and `goBack(fallback)` returns to it. A screen opened from a link falls back to its parent page.
- **Sheets and dialogs** keep Close at the top right. A sheet with steps inside it shows Back at the top left for the inner step.
- The Android Back button and gesture close the topmost thing first: menu, dialog, inner step, page. On a main page it leaves the app to the background.
- The bottom bar, its five icons and the message bar above it **do not change**.

## Rules nobody may break

- The server decides totals, permissions, plan limits and what is sent. The screen never says something was sent, paid, issued or deleted without the server's answer.
- Email, mailboxes, follow-ups, message channels and payments stay switched off. A screen for one of them says "Not available yet" when the server reports it off.
- No test or script calls a live service. Providers are faked.
- Nothing about a customer goes to an AI or a messaging service without the person's clear consent on that screen, and never more than the task needs.
- The site's security policy (`vercel.json`) isn't loosened.
- No physical address of the operator, anywhere.
- No claim of guaranteed legal compliance. General wording is labelled "not legal advice".
- Never skip, weaken or delete a test to get it passing. When a test pinned a wording or layout the owner asked to change, change the test on purpose and say so.

## Shared pieces

| Piece | File | Built by |
| --- | --- | --- |
| `BackButton`, `PageBar` | `components/ui/PageBar.tsx` | shell |
| `backLabel`, `goBack`, `previousView` | `lib/router.ts` | shell |
| `TermsPicker({open, onClose, value, onUse})` | `features/terms/TermsPicker.tsx` | Aries |
| `PaymentMethodsEditor({value, onChange, disabled})` | `features/payments/PaymentMethodsEditor.tsx` | templates |
| `TemplateCarousel({current, content, onUse, onUnlock})` | `features/templates/TemplateCarousel.tsx` | templates |
| `profile.paymentMethods`, `profile.policies`, snapshot `payment_methods` and `policies` | `lib/profile.tsx`, `lib/snapshotFields.ts`, `services/api/draft_snapshots.py` | done |
| `Step.channel` | `services/api/automation.py` | automation |

The files named here already exist with working or simple versions, so every part can be built and tested at the same time.

## The parts

### Header, home and search (shell)

One header row, 56 px plus the safe area, 52 px on a low screen. Home in this order: continue your draft, overdue and due soon,
draft totals, recent drafts, shortcuts. One log-out dialog everywhere. The Android Back button. Search finds clients first,
then invoices, then pages and settings.

### Payments, templates, Premium and setup (templates)

- **Payment methods**: a list of up to three cards. Each has a name (GCash, Maya, bank, PayPal…), details and an optional QR code. A code is added by choosing a picture of it, by the camera or by pasting a link. The picture is read on the device and never uploaded; Vayad prints a fresh, sharp code. Before saving, the card says who the code pays when the code itself says so. Premium only; Free sees what it does and one way to the plans.
- **Templates page**: a carousel. One design fills the width, its neighbours peek in, dots and arrows show the place, and **Use this** sits under the design. A grid stays one tap away for people who want to see all.
- **Customise**: colours (from the logo, from a small palette, or by hand with a contrast check), heading typeface, what the QR column shows, the closing line, the background and its strength. The invoice beside it changes at once. Customising never moves the blocks: owner direction is one place for everything.
- **Plans**: the comparison adds "Payment methods and QR codes: — / Up to 3" and "Customise your template: — / Included".

### Aries (Aries)

One window, opened from the message bar or the Aries button. On a phone it is a full-height sheet; from 900 px it has the chat list on the left.
An empty chat asks "What are you working on?" and offers a few starts that change with the account: write an invoice, plan reminders,
design a template, write terms, brainstorm. Answers can carry one card with one main button: a draft invoice, terms with **Use this**,
a design, a reminder plan, or a page to open. Every AI answer can be reported. Without consent or without the service, Aries
says what it can do on the device and keeps working for drafts.

The service gets a bounded history of the chat, never the client list, saved invoices or bank details, and returns text plus at most one typed card that the server has checked. Aries never says it sent, issued, paid or deleted something.

### Automation (automation)

The map in the owner's picture becomes a builder. A round **plus** on every connector adds a step there. A step card opens a sheet:
when, what to check, what to send, on which channel, and a move, copy and remove menu. Branches can be added to a step (IF, ELSE IF, ELSE). Zoom to fit, pan on
large maps, and an outline list for screen readers and keyboard users. Undo and redo. The server checks every change; the result and any problem show on the step it belongs to.
The page keeps saying what is a preview.

### The film (film)

The light travels to a circle, **stops**, the circle fills, a tick or icon settles in, then the light moves on. The scene shows a real Vayad reminder plan.
Owner update, 31 December 2026. The film plays automatically with music and narration and has no player buttons. Respect Silent Mode and autoplay restrictions. If the browser requires a gesture, a tap enables sound at the current frame. Keep captions, gesture and keyboard access, narrated stills for reduced motion and manual pacing with Apple assistive controls.

### Settings, help and legal (settings)

Account · Invoicing · Preferences · Sign-in and privacy · Data and cloud · Help and legal. One line per row, softer words, one icon style.
Every document carries its own version and date.

### Deletion, privacy requests and data (privacy)

Requests have a due date 30 days after they arrive. The console shows what is due. A tool carries out one approved request against the database and reports what it removed and what the law keeps.

### iPhone and iPad (iPhone)

Follows the Android app screen by screen with Apple's own controls and glass: same names, order, icons and features.
Different only where Apple requires it: Sign in with Apple, deleting the account in the app, no prices or purchase links outside the App Store, the system share sheet, Files, Photos and print, Dynamic Type and Reduce Transparency.

## Acceptance

320, 360, 390, 430, 834 and 1440 px, portrait and landscape, light and dark, larger text, keyboard only, reduced motion, right to left.
Type checks, lint, unit, contract and browser tests, an accessibility scan of every changed screen, and pictures of each changed screen looked at by a person or an agent before it is called done.
