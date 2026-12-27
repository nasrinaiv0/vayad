# Passwordless sign-in, onboarding and premium invoice designs

The passwordless onboarding build is deployed from `claude/onboarding-premium-templates`. The integration candidate adds verified identity and a durable quota. The steps marked ★ require owner action in the relevant dashboard.

## What users see
1. **Sign in** with Apple, Google, or their email (a 6-digit code and a sign-in link are both sent; either works). No passwords. New emails create an account.
2. **First sign-in → onboarding** (full screen): business or personal → details (logo, business name, type, category, email, contact number, address, website, TIN, optional bank details) → add clients now or **choose later** → pick a premium invoice design.
3. Invoices are then previewed, reviewed and printed in that design. Users edit only the content (client, items, quantities, prices, notes); the design is locked. Settings › Account › *Business details & invoice design* reopens the flow.

## Privacy boundary
- The design service receives only: use (business/personal), category, a style word, up to three colours sampled from the logo **in the browser**, and how many designs to return. Never names, contacts, the logo file, clients or amounts (asserted in `apps/web/tests/onboarding.spec.ts`).
- Designs come back as data (palette, layout family, ornament, typography, bounded vector paths in fixed zones) and are validated on the server (`services/api/designs.py`) and again in the browser. A design cannot add text, links, images or scripts. Vayad prints every word and number; totals still come from the Python service.
- Business profiles are stored per account in `public.business_profiles` (owner-only RLS) plus a device copy.

## ★ Owner setup
### Supabase Auth (project dashboard → Authentication)
- **Rate limits**: use the [provider-level sign-in limits](auth-rate-limits.md); read-only by default. Hosted application remains an explicit operator action.
- **URL configuration**: Site URL `https://vayad.nasrinai.com`; add redirect URLs `https://vayad.nasrinai.com/` and any preview origin you use.
- **Email**: enable the Email provider with "Confirm email" on. The [sign-in email template](email-templates/sign-in-code.html) includes `{{ .Token }}` and `{{ .ConfirmationURL }}` for Magic Link and Confirm signup. Set a custom SMTP sender before launch because the default sender is rate-limited.
- **Google**: create an OAuth client (Web application) in Google Cloud; authorised redirect URI `https://<project-ref>.supabase.co/auth/v1/callback`; paste client ID and secret into the Google provider.
- **Apple**: requires an Apple Developer account. Create a Services ID (Sign in with Apple, return URL `https://<project-ref>.supabase.co/auth/v1/callback`) and a Sign in with Apple key; enter Services ID, Team ID, Key ID and the key in the Apple provider. Apple secrets expire every 6 months; calendar a renewal.
- **Database**: migration 009 is already represented in the hosted history; do not replay it. The remaining 010–016 rollout requires fresh backup/restore and isolated acceptance. See the [audit checkpoint](audit-remediation-progress.md).

### OpenRouter (Vercel project → Environment Variables, Production and Preview, server-side only)
- `VAYAD_OPENROUTER_API_KEY`: a key created for Vayad with a monthly credit limit set in OpenRouter.
- `VAYAD_OPENROUTER_TEMPLATE_MODEL` selects one approved model for invoice layouts. Use `z-ai/glm-5.3:free` for the free route. See [invoice models and saved artwork](invoice-models.md) for the choices, pricing controls and checks.
- `VAYAD_OPENROUTER_MODELS` selects the approved shared order for chat and background screening. An empty template override uses this shared selection. It can incur charges.
- `VAYAD_BACKGROUND_GENERATION_ENABLED=1` turns on page backgrounds, which are billed per image. `VAYAD_OPENROUTER_IMAGE_MODEL` picks one of the approved models in `design_backgrounds.py`. Backgrounds also need `VAYAD_DESIGN_GENERATION_ENABLED=1`, the key and a Premium plan, and count against the same OpenRouter limits. Each account can make 10 a calendar month, for invoices only.
- This backend candidate also requires verified account identity, and a scoped quota database login. Vayad sets no request limit of its own: the limits on the OpenRouter key apply. Guests and requests without an approved reservation receive the built-in collection. See [the release record](codex-readiness.md) for activation and the remaining UI integration.

### Email to client (Resend, server-side only)
- `VAYAD_RESEND_API_KEY`: a sending-only key for the verified domain. `VAYAD_INVOICE_EMAIL_FROM`: the address on that domain. `VAYAD_INVOICE_EMAIL_ENABLED=1` turns it on. Needs a Premium plan, a personal workspace and `VAYAD_MAILBOX_DATABASE_URL`, where each email is counted.
- Limits for each account in 24 hours: 50 emails to at most 20 different people from Vayad's address, and 200 from the person's own mailboxes. They are in `20261225123000_daily_email_limit.sql`.
- People can also send from their own mailbox. See the variables in the [production runbook](production-runbook.md).

## Verification (this branch)
`uv run --locked pytest -q` (design generator: privacy of the request, validation of generated output, fallbacks, rate limit); SQL suites on fresh PostgreSQL 16 including `supabase/tests/business-profiles.sql`; Playwright `onboarding.spec.ts`, `settings-fullscreen.spec.ts` and the full suite. Native iPhone/iPad/Mac sign-in is not part of this change (the SwiftUI app still needs Sign in with Apple wired natively).
