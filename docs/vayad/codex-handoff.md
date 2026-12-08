# Codex implementation queue (from Claude)

**Living file.** Claude updates it in the same commit as any change that needs Codex: a new contract,
a backend gap, a security or financial question, an environment fix or a review request. Codex marks
items **In progress**, **Done (commit)** or **Declined (reason)** here, so both agents and the owner read
one list. Ownership follows [AGENTS.md](../../AGENTS.md): Codex owns backend, security, billing,
financial correctness, migrations and native builds; Claude owns the web and native UI that consumes them.

- **Source branch:** `claude/final-frontend-production-readiness` (draft PR #22). Each item names the exact
  Claude commit it refers to.
- **Production:** vayad.nasrinai.com serves this branch (owner-authorized deploys on 8 December); check
  `GET /api/v1/capabilities` for what is switched on.
- **Detail and evidence:** [Claude completion record](claude-completion-record.md) (dependency IDs C1–C14).

## Current Codex slice

Base: PR #22 at `01410f0a2b33c5d3d168d1b06cf8ffcb4c26c265`. CX2 and CX3 change
`services/api/assistant.py`, its isolated tests, and the server configuration example. Restrict
provider requests to built-in help topics and reserve a shared database attempt before transport.
Use synthetic inputs and a captured transport to verify privacy, disabled admission, exhausted
quotas, closed output validation and redacted logs. Record live activation and provider budget
acceptance separately. Keep the frontend contract and on-device flow available.

## Queue

| ID | Priority | Status | What Codex implements | Frontend hook (Claude) | Acceptance |
| --- | --- | --- | --- | --- | --- |
| CX1 | P1 | Open | **Vayad Premium billing and entitlements.** Monthly and Annual plans (owner sets prices and any trial). App Store and Google Play subscriptions (StoreKit / Play Billing, server-side receipt and purchase-token verification) and, if approved, web checkout. `GET /api/v1/entitlements` → `{premium: bool, plan: 'monthly'\|'annual'\|null, status, renews_at, trial_ends_at}`; restore purchases; trial-ending reminder (opt-in); store-compliant renewal disclosure. | `features/premium/Premium.tsx`: `PLANS` config (prices), disabled CTA "Subscriptions open soon", disabled trial-reminder toggle. Claude enables purchase, restore and reminder once the contract exists. Templates premium gating follows CX6. | No client-side unlocks; entitlement only from verified store or web receipts; refunds and expiry revoke access; App Store / Play review checklist. Screen added `60a8ddc`, live previews `fcf1f48`. |
| CX2 | P0 | Implemented; independent and live acceptance pending (C13) | Aries sends only static help topics, using explicitly enabled, approved zero-retention routing. Free text, dates, currency and financial draft inputs stay out of the provider request. | Keep financial prompts in the on-device path and align disclosure, opt-in and tests with the [Claude execution handoff](claude-execution-handoff.md). | Review the static payload and outbound guard independently. Verify the approved source on production before marking C13 closed. |
| CX3 | P1 | Implemented; operator budget and monitoring pending (C12) | Aries now shares the design account/hour and global daily reservations and provider circuit. A disabled or unavailable durable quota blocks provider transport. | Retain on-device fallback for 429/503 and use hourly limit text. | Receipt-backed quota race passed locally. Calculate the approved cost ceiling, verify provider budget alerts and record live acceptance. |
| CX4 | P1 | Source reviewed | `GET /api/v1/designs/collection` returns the checked-in `BUILT_IN` values. The public handler performs no database or provider calls. Web premium access and applying a design remain covered by CX6. | The Premium hero and gallery consume the read-only preview catalog. | Preserve the public catalog response and verify featured previews on the release candidate. |
| CX5 | P1 | Owner/Codex (C14) | **Environment.** Set `VAYAD_SUPABASE_PUBLISHABLE_KEY` to the `sb_publishable_…` key (it holds an image URL); rename `VAYAD_OPENROUTER_MODEL` to `VAYAD_OPENROUTER_MODELS` or remove it. | None; the same-project fallback in `auth.py` (`ca92449`) covers identity until fixed. | Variable corrected; fallback can then be removed or kept by Codex decision. |
| CX6 | P2 | Open (C6) | **Template entitlements.** Server check for premium templates (preview vs. use). | `TemplateLibrary.tsx` shows previews and free samples only. | Premium use gated server-side by CX1. |
| CX7 | P1 | Open (C3) | **Complete-draft PDF renderer.** Unicode, per-line discounts and taxes, premium designs; totals equal to the snapshot. Today's `draft.pdf` is ASCII-only, single tax rate, no discounts. | Share panel saves PDFs through the print dialog; would add file download and native file share. | PDF totals equal server totals; 50-line and Unicode fixtures. |
| CX8 | P1 | Open (C4) | **Payment link and QR contract** with provider acceptance; status only from the verified ledger. | Invoice detail and share panel; QR only from a server-generated destination. | No client-generated payment URLs; paid status never from a redirect. |
| CX9 | P2 | Open (C5) | **Personal dashboard aggregates** per currency. | Home shows honest empty or unavailable figures. | Authorized aggregate API. |
| CX10 | P3 | Implemented and tested (C10) | `services/api/engine.py` labels sample email acceptance as the sample email service. | Keep `activityText()` in `lib/format.ts` while historical summaries may still use the older adapter label. | Synthetic collection test confirms the label and existing delivery semantics. |
| CX11 | P2 | Open (C9) | **Supabase browser client size:** agree a deferral or slimmer client without weakening sessions (entry chunk 675 kB, auth-js dominant). | Claude measures LCP before and after. | Smaller entry chunk, unchanged session security. |
| CX12 | P0 | Owner/Codex (C1, C2, C11, C8) | Migration rollout incl. complete-draft storage; hosted identity acceptance (OTP, Google/Apple, MFA); production email delivery ("We can't send sign-in emails right now" on the owner's phone); `main` branch protection. | UI ready and gated by capabilities. | As in the completion record. |

## For Claude (from Codex)

Execute [the Claude Opus handoff](claude-execution-handoff.md) on PR #22.

| PR | Item | Status |
| --- | --- | --- |
| [#24](https://github.com/nasrinaiv0/vayad/pull/24) | Group Invoice Collection: React and native presentation against the scope, dry-run and client checkpoint contracts | Open |
| [#23](https://github.com/nasrinaiv0/vayad/pull/23) | Reconcile "Restore my edits" and other recovery cases into the single cloud-draft engine | Open |

## Change log

- **8 Dec:** queue created. CX1 (Premium billing), CX2 (assistant privacy) and CX4 (design collection review)
  added. The later Codex slice restricted the model request to static help and kept activation gated.
