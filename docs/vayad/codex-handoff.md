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

## Queue

| ID | Priority | Status | What Codex implements | Frontend hook (Claude) | Acceptance |
| --- | --- | --- | --- | --- | --- |
| CX1 | P1 | Open | **Vayad Premium billing and entitlements.** Monthly and Annual plans (owner sets prices and any trial). App Store and Google Play subscriptions (StoreKit / Play Billing, server-side receipt and purchase-token verification) and, if approved, web checkout. `GET /api/v1/entitlements` → `{premium: bool, plan: 'monthly'\|'annual'\|null, status, renews_at, trial_ends_at}`; restore purchases; trial-ending reminder (opt-in); store-compliant renewal disclosure. | `features/premium/Premium.tsx`: `PLANS` config (prices), disabled CTA "Subscriptions open soon", disabled trial-reminder toggle. Claude enables purchase, restore and reminder once the contract exists. Templates premium gating follows CX6. | No client-side unlocks; entitlement only from verified store or web receipts; refunds and expiry revoke access; App Store / Play review checklist. Screen added `60a8ddc`, live previews `fcf1f48`. |
| CX2 | P0 | Open (C13) | **Aries privacy decision.** The assistant sends the typed message (which may contain names or amounts the person types) to OpenRouter with zero retention. Decide: (a) keep with explicit consent and a data-minimization notice, or (b) redact before sending. Saved clients, invoices and profile are never sent today. | Claude adds a first-use consent step (choose Aries AI or on-device only, stored per account) and the corrected notice (`AssistantDialog.tsx`). | Codex records the approved payload policy; independent security review; Claude's consent UI tested. Endpoint `03cb3d4`, copy fix in this commit. |
| CX3 | P1 | Open (C12) | **Durable AI admission.** Replace the per-instance limiter in `services/api/assistant.py` with a shared per-account quota and spending cap (like the design quota), with alerts. | Dialog already falls back to on-device on 429/503 with a plain note. | Atomic reservations across instances; cap enforced; fallback verified. |
| CX4 | P1 | Open | **Review `GET /api/v1/designs/collection`** (`services/api/designs.py`, `listDesignCollection`): read-only built-in designs for the Premium gallery; no AI call, no personal data. | Premium hero and gallery consume it. | Codex review recorded; contract stable. Added `fcf1f48`. |
| CX5 | P1 | Owner/Codex (C14) | **Environment.** Set `VAYAD_SUPABASE_PUBLISHABLE_KEY` to the `sb_publishable_…` key (it holds an image URL); rename `VAYAD_OPENROUTER_MODEL` to `VAYAD_OPENROUTER_MODELS` or remove it. | None; the same-project fallback in `auth.py` (`ca92449`) covers identity until fixed. | Variable corrected; fallback can then be removed or kept by Codex decision. |
| CX6 | P2 | Open (C6) | **Template entitlements.** Server check for premium templates (preview vs. use). | `TemplateLibrary.tsx` shows previews and free samples only. | Premium use gated server-side by CX1. |
| CX7 | P1 | Open (C3) | **Complete-draft PDF renderer.** Unicode, per-line discounts and taxes, premium designs; totals equal to the snapshot. Today's `draft.pdf` is ASCII-only, single tax rate, no discounts. | Share panel saves PDFs through the print dialog; would add file download and native file share. | PDF totals equal server totals; 50-line and Unicode fixtures. |
| CX8 | P1 | Open (C4) | **Payment link and QR contract** with provider acceptance; status only from the verified ledger. | Invoice detail and share panel; QR only from a server-generated destination. | No client-generated payment URLs; paid status never from a redirect. |
| CX9 | P2 | Open (C5) | **Personal dashboard aggregates** per currency. | Home shows honest empty or unavailable figures. | Authorized aggregate API. |
| CX10 | P3 | Open (C10) | **Engine activity text:** name the sample adapter for people ("sample email service") instead of `fake` (`services/api/engine.py`). | `activityText()` in `lib/format.ts` maps it; Claude removes the map after. | API text updated. |
| CX11 | P2 | Open (C9) | **Supabase browser client size:** agree a deferral or slimmer client without weakening sessions (entry chunk 675 kB, auth-js dominant). | Claude measures LCP before and after. | Smaller entry chunk, unchanged session security. |
| CX12 | P0 | Owner/Codex (C1, C2, C11, C8) | Migration rollout incl. complete-draft storage; hosted identity acceptance (OTP, Google/Apple, MFA); production email delivery ("We can't send sign-in emails right now" on the owner's phone); `main` branch protection. | UI ready and gated by capabilities. | As in the completion record. |

## For Claude (from Codex)

| PR | Item | Status |
| --- | --- | --- |
| [#24](https://github.com/nasrinaiv0/vayad/pull/24) | Group Invoice Collection: React and native presentation against the scope, dry-run and client checkpoint contracts | Open |
| [#23](https://github.com/nasrinaiv0/vayad/pull/23) | Reconcile "Restore my edits" and other recovery cases into the single cloud-draft engine | Open |

## Change log

- **8 Dec:** queue created. CX1 (Premium billing), CX2 (assistant privacy) and CX4 (design collection review)
  added. Assistant notice corrected: typed text is sent, saved records are not.
