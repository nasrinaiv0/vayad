# Vayad

Vayad makes invoices for people who work for themselves and for small businesses. Add a client and the work, and Vayad fills in the next number and works out the total. The list shows what is due, overdue and paid. Reminders are ready on their day, and the person sends them with the app the client uses.

It runs on the web, on Android (the same web app in a shell) and on iPhone, iPad and Mac (SwiftUI). A Python service and Postgres keep the records, the totals and the rules. Vayad doesn't collect payments and doesn't register invoices with a tax authority. What an invoice is here: [real invoices](docs/superpowers/specs/2026-12-26-real-invoices-design.md) and [invoice workflows](docs/vayad/invoice-workflows.md).

| Folder | What is in it |
| --- | --- |
| `apps/web` | React and TypeScript, also the Android app's screens |
| `apps/android`, `apps/apple` | The Android shell, and the iPhone, iPad and Mac app |
| `services/api` | FastAPI: totals, saved invoices, reminders, PDFs, Aries |
| `supabase` | Database updates and their tests |
| `contracts` | Policies, help, templates and countries, shared by every app |
| `store` | Pictures and texts for the App Store and Google Play |

## Implementation ownership

Read [AGENTS.md](AGENTS.md) before changing Vayad and [CLAUDE.md](CLAUDE.md) for the frontend standards. Codex owns every implementation area, including web, Apple and Android design and development, testing and all work previously assigned to Claude. Release approval remains with the owner.

To resume development, open the [engineering handoff](docs/vayad/continue.md). For local changes, missing features, current limitations and prioritized acceptance steps, see the [next agent handover](docs/vayad/next-agent.md). Use the [change map](docs/vayad/change-map.md) to find a feature and the [verification guide](docs/vayad/verification-2026-12-21.md) to reproduce the checks.

The [implementation queue](docs/vayad/codex-handoff.md) tracks open work. The [work record](docs/vayad/claude-completion-record.md#13-december--codex-implementation-ownership) documents changes and local verification. Check the [release checklist](docs/vayad/master-release-checklist.md) before any rollout.
