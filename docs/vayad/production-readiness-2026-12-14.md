# Vayad production readiness — 14 December 2026

One go/no-go list for vayad.nasrinai.com. It builds on the
[P0–P2 audit record](audit-remediation-2026-12-14.md) and the [Codex queue](codex-handoff.md).
Each item lists who closes it.

## Live now and safe to keep serving

- vayad.nasrinai.com serves PR #27's branch, deployed manually after exact-head CI passed.
  Git deployments stay disabled (`vercel.json` `git.deploymentEnabled: false`).
- Every risky capability is off and reported honestly: `email_live`, `payments_live`,
  `ai_assistant`, `issuance` and `mail_connections_configured` are false. Group Collection runs
  only on preview deployments.
- Security headers on every response: CSP (`default-src 'self'`, no inline script, no framing),
  HSTS for 2 years, `nosniff`, `no-referrer`, `X-Frame-Options: DENY`, and a locked-down
  Permissions-Policy.
- API smoke checks pass: health 200, capabilities 200, private routes 401 without a session,
  unknown routes 404, OAuth callback 303 with `no-store`.
- Frontend: browser suite green at 188 tests, WCAG 2.2 AA sweep in light and dark, no horizontal
  overflow from 320 to 1440 px, load-failure boundary, no-border design.

## Added in this pass (Claude)

| Item | Before | After |
| --- | --- | --- |
| Hashed JS/CSS caching | `max-age=0, must-revalidate`, so every visit re-fetched about 50 files | `/assets/*`: `max-age=31536000, immutable` |
| Brand and mascot images | `max-age=0` | 1 day, plus 7 days stale-while-revalidate |
| Link previews | none | Open Graph and Twitter tags using the approved app icon |
| Install | no manifest, no iOS icon | `manifest.webmanifest`, `apple-touch-icon`, light and dark `theme-color` |
| Crawlers | `robots.txt` 404 | allows the site, disallows `/api/` |

Lab baseline before the change, on the live site (390 px viewport, 150 ms RTT, 1.6 Mbps, 4× CPU):
first visit LCP 2.62 s, CLS 0; repeat visit LCP 1.41 s, still downloading all 50 requests. The
after-deploy measurement goes in the change log below. Lab numbers are not field data.

## Hold: must be closed before a full production release

| # | Gate | Owner | Status |
| --- | --- | --- | --- |
| 1 | Fresh production backup, checksum and restored rehearsal before any hosted schema write | Owner + Codex | Open: no authorized backup artifact yet |
| 2 | CX13: promote the proposals migration 019 depends on into a tracked forward migration | Codex | In progress: PR #28 (draft, CI green) |
| 3 | Apply migrations 020–023 and the approved proposals to the hosted database | Codex, with owner authorization | Blocked on 1 and 2 |
| 4 | CX25: security check of the mailbox connection slice (separate reviewer optional) | Codex | Open |
| 5 | CX27: check of migration 023 (separate reviewer optional) | Codex | Open |
| 6 | CX16: late-enrolment window (changes discovery and preview together) | Codex | Implemented 19 December in `20261219155800`; review pending |
| 7 | CX22: limits for the public portal lookup | Codex | Fixed in the proposal 22 December; review and edge limit pending |
| 8 | Supabase advisor findings after restore (SECURITY DEFINER grants, leaked-password protection, indexes) | Codex | Open |
| 9 | Protect `main`: required checks | Owner (repository admin) | Open: `main` is unprotected |
| 10 | Independent review of the stack | — | Not required since the owner's decision of 22 December |
| 11 | Merge the stack to `main` in one merge from #27's branch | Owner authorization | After 1–10 |

## Optional features: each needs its own approval

- **Email sending:** [email go-live checklist](email-go-live-checklist.md), covering the Google and
  Microsoft apps, the database proposals, Vercel variables, then live-send approval.
- **Payments, invoice issuance, AI assistant:** stay off until their provider, legal and
  accounting gates in [security-release-gates.md](security-release-gates.md) are met.

## Change log

- 14 Dec: checklist created; caching, link preview, manifest and robots added (Claude).
- 14 Dec: deployed `8f715f7` (`dpl_Ab4zufhGVmKvrVa21MyEp1n2gjik`) with the owner's new logo. Live checks:
  `/assets/*` returns `max-age=31536000, immutable`; logo files return 1 day plus SWR; the manifest is
  served as `application/manifest+json`; robots returns 200. Same lab profile: first visit LCP 2.59 s
  (was 2.62 s), repeat visit LCP 0.83 s (was 1.41 s) and network idle 1.35 s (was 2.70 s). CLS 0.
