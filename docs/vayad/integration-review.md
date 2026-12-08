# Production integration review packet

The integration starts from PR #6 at 2a5f87ed6b2b4d35f36dbcf861e6c5177db7fded, restores the original PR #5 archives and controller at d8f61ce96da9eff5d2c20924de006d6d67f5ecf0, and uses the template service, renderer and dependency locks from PR #7 at 63c22292d9154b039ac5967fca4520644aa04730. The importer validates the original digests before populating public assets. The PR #6 layout regression suite remains active.

## Independent reviewer handoff

The owner deferred the Claude Opus 5.5 review for this frontend release. When that review proceeds, use the exact commit identified by the GitHub Actions run. Inspect screenshots inside its evidence artifact. Exercise theme, compact and landscape navigation, focus, reduced motion, asset failure, tab changes during animation, sample PDF export, template permissions and rounding. Report each finding with file, reproduction, viewport and severity. Check the original archive digests independently.

The integration browser regression initially failed because the workspace did not render the original mark. It now loads the original icon and Aries image under reduced motion. The browser suite also exercises the draft calculator and sample download against the Python service.

## Open release decisions

Production identity, workspace membership, durable private storage, backup recovery, issuance and regional invoice approval remain outstanding. The service runs in draft-only mode. Accessible PDF and Unicode coverage, native devices, legal review and independent review are pending. A passing preview or CI run is insufficient for production approval.

## Supabase connection and Philippine launch scope

The owner selected Supabase Auth and Postgres, worldwide availability, and Philippine invoicing as the first issuance market. The browser supports existing accounts using email/password and a personal draft workspace. The Supabase browser client persists the session in same-site cookies and refreshes it automatically. Each account can save calculated drafts and reopen its fifty most recent entries. An account change resets the editor. The database grants column-specific inserts and owner-only reads. No service-role key is required.

The configured project is zeuvupohuhhmlwhcomnb. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY in the local build environment. Review the migration before applying it and verify two accounts against the real Auth and Data APIs. The isolated tests use a simulated sign-in and a disposable PostgreSQL auth schema. Those tests do not establish tenant configuration, session revocation, MFA, backups, business-team roles or recovery.

PHP is the default currency. Philippine BIR registration, invoicing fields, numbering, electronic reporting, retention and privacy obligations require qualified review for the intended taxpayer type. Release approval for any additional country requires its own legal and tax determination. Draft subtotals and sample PDFs remain provisional.

## Frontend release candidate

The four workspace tabs support direct links and browser history. The invoice editor distinguishes starting a new draft from resuming one. It displays line totals returned by the API and prints a provisional estimate. The template library supports keyboard navigation, search and empty states. Settings persist the selected theme. Workspace actions include in-app help. Signed-in users can add, search and edit private contacts after the client migration is applied.

Checks cover mobile draft replacement, refresh-token recovery, separate owners reading and editing clients, template search, printable totals and focus restoration. Screenshots in the CI artifact cover mobile, tablet and desktop in both themes. The Vercel configuration packages Vite assets and one Python ASGI function for the existing API routes.

The configured Supabase project had an empty public schema at the last management API check. The personal draft and client migrations have been exercised on disposable PostgreSQL-compatible databases. Both migrations were subsequently applied to the designated Vayad project. A read-only inspection confirmed row-level security, two draft policies, three contact policies and no anonymous read grant on either table. The live two-account exercise and hosted frontend-to-function smoke test are outstanding.
