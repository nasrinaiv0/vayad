# Passwordless sign-in, onboarding and premium invoice designs

Status: built and tested on branch `claude/onboarding-premium-templates` (stacked on draft PR #15). Not deployed. The steps marked ★ are owner actions in external dashboards; nothing here was changed in production.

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
- **URL configuration**: Site URL `https://vayad.nasrinai.com`; add redirect URLs `https://vayad.nasrinai.com/` and any preview origin you use.
- **Email**: enable the Email provider with "Confirm email" on. In *Email templates*, paste `docs/vayad/email-templates/sign-in-code.html` into both **Magic Link** and **Confirm signup** (subject: "Your Vayad sign-in code"); it contains `{{ .Token }}` (the 6-digit code) and `{{ .ConfirmationURL }}` (the one-tap link), with light and dark mode. Set a custom SMTP sender before launch; the default sender is rate-limited.
- **Google**: create an OAuth client (Web application) in Google Cloud; authorised redirect URI `https://<project-ref>.supabase.co/auth/v1/callback`; paste client ID and secret into the Google provider.
- **Apple**: requires an Apple Developer account. Create a Services ID (Sign in with Apple, return URL `https://<project-ref>.supabase.co/auth/v1/callback`) and a Sign in with Apple key; enter Services ID, Team ID, Key ID and the key in the Apple provider. Apple secrets expire every 6 months; calendar a renewal.
- **Database**: apply `supabase/migrations/202612070009_business_profiles.sql` after a backup (production migration requires your explicit go-ahead).

### OpenRouter (Vercel project → Environment Variables, Production and Preview, server-side only)
- `VAYAD_OPENROUTER_API_KEY`: a key created for Vayad with a monthly credit limit set in OpenRouter.
- Models (owner decision): **Claude Sonnet 5.5** (`anthropic/claude-sonnet-5.5`) first, **GPT-4o** (`openai/gpt-4o`) if it is unavailable, sent as OpenRouter's `models` fallback list.
- Privacy routing (fixed in code): every request carries `provider: {"data_collection": "deny", "zdr": true}`, so OpenRouter routes only to endpoints with zero data retention that do not store or train on prompts. If no such endpoint is available for either model, OpenRouter refuses the request and Vayad shows its built-in collection; it never routes elsewhere. The request itself holds no business details (category, style, colour hints and count only).
- Also in OpenRouter → Settings → Privacy: turn off "Enable training and logging" (prompt logging) for the account, so the account-level setting matches the per-request one.
- Optional `VAYAD_OPENROUTER_MODELS`: up to 3 comma-separated slugs to replace the defaults (for example if OpenRouter publishes Sonnet 5.5 under a different slug; check its model page). Malformed values are ignored. The privacy routing cannot be changed by configuration.
- Without the key, Vayad uses its built-in premium collection (8 designs). Signed-in users are limited to 6 generations per hour per server instance; guests always get the built-in collection. Any failure falls back to the collection with a clear note.

## Verification (this branch)
`uv run --locked pytest -q` (design generator: privacy of the request, validation of generated output, fallbacks, rate limit); SQL suites on fresh PostgreSQL 16 including `supabase/tests/business-profiles.sql`; Playwright `onboarding.spec.ts`, `settings-fullscreen.spec.ts` and the full suite. Native iPhone/iPad/Mac sign-in is not part of this change (the SwiftUI app still needs Sign in with Apple wired natively).
