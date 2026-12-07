# Vayad sign-in rate limits and Vercel settings

Codex owns this operational change. Base is [PR #16](https://github.com/nasrinaiv0/vayad/pull/16) at `381b07d977829d510db11a6551c8ac2fa45acae9`. The web client sends Auth requests directly to Supabase. Apply the limits to Supabase Auth so they cover direct requests from web and native clients. This change requires no frontend edits.

## Auth limits

Use these per-IP refill limits. Supabase uses token buckets and can allow short bursts. The existing per-address cooldown and project email quota are independent.

| Supabase setting | Requests per five minutes | Effect |
| --- | --- | --- |
| `rate_limit_otp` | 10 | Sign-up and sign-in request bucket, including email codes and magic links |
| `rate_limit_verify` | 10 | Code and magic-link verification |
| `rate_limit_token_refresh` | 100 | Shared token endpoint for password grants, PKCE exchanges and refreshes |

Use the script to read existing values first. It keeps any lower configured value. The script changes only these three keys and reads them back after applying. Use a Supabase Management API token scoped to the intended project with Auth configuration read/write access. Supply it through `SUPABASE_ACCESS_TOKEN` in the operator's environment. Use a staging project before the production change when one is available.

```sh
python3 tools/configure_auth_rate_limits.py <supabase-project-ref>
python3 tools/configure_auth_rate_limits.py <supabase-project-ref> --apply
```

In staging, exercise one legitimate sign-in and confirm the provider returns HTTP 429 above the configured rate once its burst allowance is used. Include the token-exchange and refresh path in the smoke test. Use test accounts and avoid sending duplicate live emails during verification. [Supabase Auth limits](https://supabase.com/docs/guides/auth/rate-limits) · [Change Auth limits](https://supabase.com/docs/guides/auth/rate-limits/change)

## Environment values

See [the environment template](../../.env.example) for purpose and scope. Production currently uses the existing public Supabase URL and publishable key. The server JWT settings configure public keys and claims for token validation. Workspace authorization also requires a server-side membership resolver.

Use the approved OpenRouter key and model as a pair. Without a configured pair, the design endpoint uses the built-in designs. For the recurring draft runner, use an isolated database URL with the runner role and the matching scheduler bearer secret. Leave scheduler placeholders in place until the intended database and schedule are approved. Apple and Google OAuth credentials belong in Supabase Auth. `SUPABASE_ACCESS_TOKEN` belongs in the operator's environment for this script.

Verification plan includes mocked Management API read, apply, read-back behavior, the unchanged local behavior without a token, and exact-head GitHub checks. Vercel deployment and hosted sign-in verification are separate from saving configuration values.

## Setup and verification recorded December 7, 2026

Vercel production now has the verified Supabase issuer, public ES256 JWKS and authenticated audience, each with a purpose comment. The existing browser entries and branch-scoped scheduler placeholders also have purpose comments. A metadata read confirmed all nine entries. The OpenRouter pair and live scheduler credentials remain pending their approved values.

The management command passed fixture tests for read-only inspection, preserving stricter limits, applying and reading back only the three intended settings, idempotency and rejection of malformed credentials or redirected responses. Hosted limits remain unverified because the current execution environment has no Auth configuration credential. No Vercel deployment or live sign-in test was run.
