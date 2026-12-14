# Complete personal draft integration

Codex owns the complete web and native draft workflows. The initial browser integration shipped in PR #20. See the [work record](claude-completion-record.md#13-december--codex-implementation-ownership) for current verification.
The browser embeds the same checked-in locale catalog consumed by FastAPI so
preferences work offline. The public catalog endpoint remains available to
other clients. Independent visual and engineering acceptance is pending. Use the generated interfaces in
[OpenAPI](../../contracts/openapi.json) and [TypeScript](../../apps/web/src/schema.ts).
The design, issuance and payment routes have separate capability gates.

## HTTP contract

| Operation | Request | Success |
| --- | --- | --- |
| `GET /api/v1/capabilities` (`getCapabilities`) | No request body | `complete_drafts_configured` indicates whether to offer complete personal draft storage. The write can still fail if the server or database is unavailable. |
| `POST /api/v1/personal/drafts/{draft_id}` (`saveCompletePersonalDraft`) | `DraftContent`, bearer access token, `X-Vayad-Workspace: personal` | `CompleteDraft` with authoritative provisional totals. The ID is the UUID supplied in the path. |
| `GET /api/v1/personal/drafts/{draft_id}` (`getCompletePersonalDraft`) | Same session and workspace headers | A `CompleteDraft` including its optional next revision UUID, or `{"status":"legacy"}`. |
| Supabase RPC `export_personal_records` | Current Supabase session with required MFA | Each owned draft has `snapshot` when complete and `null` when legacy. Includes the account's own business profile. Keep this shortcut for downloads within its limit. |
| `DELETE /api/v1/personal/drafts/{draft_id}` (`deleteCompletePersonalDraft`) | Latest complete revision UUID and the same personal session headers as save | Empty 204 for removal or replay, 409 for a newer revision, 404 for an unavailable complete draft, 503 when disabled. |
| `GET /api/v1/personal/records/{section}` (`exportPersonalRecordsPage`) | Same personal session headers and optional UUID `after` query | Version 2 page with up to five typed records and `next_after`. Null ends the section. |

### Draft deletion and larger exports

Read `draft_privacy_configured` from the capabilities response before exposing
the new controls. Show the latest snapshot and confirm that deleting it also
removes prior revisions and cancels their schedules. Keep independently saved
copies visible. On 409, load the latest revision and request confirmation again.
Clear cached revisions only after the 204. Keep the current editor intact after
a failed deletion and send the same UUID for a retry.

For a larger export, traverse the six `ExportSection` values defined in the
generated contract. Apply each page's `next_after` to the same section, starting
without a cursor. Use no-store fetches and retain results only for the requested
download. Discard partial results on account switch. An example terminal result
is `{"version":2,"section":"drafts","records":[],"next_after":null}`.
Pages read current records independently. Freeze edits during collection when
practical, and retain verified privacy-intake support for account snapshots and
records outside the personal workspace.

Example revision save body with fictional records.

```json
{
  "client_name": "Example Client",
  "payment_terms_days": 30,
  "previous_draft_id": "93000000-0000-4000-8000-000000000001",
  "sender": {"name": "Example Studio"},
  "customer": {"name": "Example Client", "email": "client@example.test"},
  "draft_number": "DRAFT-41",
  "reference": "PO-42",
  "payment_instructions": "Contact the seller for payment options.",
  "presentation": {"sender_label": "Example Studio"},
  "custom_fields": {"Project": "Training"},
  "invoice": {
    "currency": "PHP",
    "issue_date": "2026-12-07",
    "due_date": "2027-01-06",
    "terms": "Net 30",
    "notes": "Example note",
    "items": [{"description":"Service","quantity":"2","unit":"hour","unit_price":"56.00",
               "discount_amount":"11.20","tax_percent":"12","tax_inclusive":true}]
  }
}
```

The response contains `status: "complete"`, `snapshot.version: 1`,
`snapshot.content`, `snapshot.totals.kind: "provisional"` and
`snapshot.totals.total: "100.80"`. The example line's net is `90.00`
and tax is `10.80`. The server rejects simultaneous nonzero percentage and
fixed discounts, fixed discounts greater than the line gross, unsupported
currency precision, and due dates inconsistent with the supplied term.
`next_draft_id` is null at the tip. Other values identify a successor the
client may read under the same session. New recurring drafts retain the
customer reference and presentation, use occurrence-local dates and receive
a separate draft identity without the source draft number or revision link.

All financial values use decimal strings. `gross` is the quoted quantity times
unit price before discount, so inclusive lines include tax in that amount.
`net` and `taxable_total` exclude tax. Show the server's `total` directly.
Draft identification fields and payment text are printable user input.
Issue numbering, verified recipients, ledger state and capability flags remain
server decisions. `presentation.design` uses the existing `TemplateSpec`.
`presentation.logo_png` is an existing prepared PNG data URL, limited to
400,000 characters and 256 × 256. Convert it to a blob URL with
`lib/draftLogo.ts` and revoke it when the rendering is released.
Keep logos, contact data and payment instructions out of telemetry and design
generation requests.

## Affected frontend surfaces

- `features/account/privateWorkspace.ts` and `lib/api.ts` handle authenticated saves,
  the existing draft list and secure requests. Confirm the bearer still
  belongs to the active account before applying asynchronous results.
- `lib/draft.tsx`, `features/invoices/InvoiceEditor.tsx`, `InvoiceList.tsx`,
  `InvoiceDetail.tsx` and the account dialog restore fields and track the
  current cloud revision. A missing optional field stays absent.
- `lib/profile.tsx`, `features/design/DesignedPaper.tsx`, `PremiumInvoice.tsx`
  and `features/share/ShareDialog.tsx` bind print/export to the private
  snapshot and server totals. Opening an old snapshot keeps its captured
  branding even if the current profile changed.
- `features/settings/Settings.tsx`, `RecurringDrafts.tsx`, `AccountMfa.tsx`,
  `AccountSessions.tsx` and `PrivacyRequests.tsx` consume the existing export,
  session and privacy paths. Distinguish a submitted privacy request from
  completed deletion. Hide scheduling offers for legacy drafts.
- `features/automation/AutomationStudio.tsx`, `features/home/Home.tsx` and native
  screens use the current preview and feature availability contracts. Production
  issuance, hosted QR/payment and live collection controls require separate
  backend contracts and acceptance.

## Acceptance cases

1. Two isolated accounts save, reload and restore every supported field.
   Cover PHP, USD, EUR, long text, a prepared logo, native font scaling,
   multi-page output and the current premium design.
2. A lost response is retried with the same UUID and request. Edited content
   gets a new UUID and the current complete predecessor. Two concurrent edits
   of that predecessor produce one successor and one 409. Follow the latest
   revision on explicit user action. Preserve unsent edits during recovery.
3. An owned legacy record opens with an incomplete-history label and only the
   legacy financial inputs. Saving a consciously completed draft starts a
   separate complete record.
4. Handle 401 by reacquiring an active session, 403 by reassessing account
   assurance, 404 identically for missing and foreign records, 409 as a
   retry or edit conflict, 413/422 as repairable validation, and 503 with
   offline recovery. Never display a cloud saved label before success.
5. Sign-out and account switching clear stored private views, blob URLs,
   outstanding requests and device queues in the prior account context. Run
   two-browser offline/reconnect tests, MFA and revocation tests, and verify
   keyboard, accessible status announcements, reduced motion and print.
6. Confirm void/issued/paid wording and QR behavior only after their signed
   backend contracts and provider acceptance exist. A browser or QR action
   alone never changes financial status.

## Settings integration

- In `Settings.tsx`, `PersonalExport` preserves the optional `business_profile`
  and all draft snapshots in the version-one file. Validate the known envelope and treat
  `business_profile: null` or a missing property as normal for older schemas.
  Keep the privacy request fallback for SQLSTATE `54000`. Add a browser
  download assertion for the complete profile and snapshot fields, then
  cover an account switch while a download is pending.
- In `BusinessProfiles.tsx` and `lib/profile.tsx`, surface cloud and local
  save outcomes separately. Supabase assigns the authoritative profile
  `updated_at` on the proposed schema. Its legacy upsert still accepts the
  old payload. Keep profile and workspace-default errors scoped to the
  active account. Verify an active session, an expired or revoked session
  and an account with a verified second factor.
- In `PrivacyRequests.tsx` and `RecurringDrafts.tsx`, an unavailable intake
  or runner can also indicate a stale session after the Settings SQL
  upgrade. Preserve active records in the account, clear stale UI state on
  identity change, and prompt for auth or MFA when the auth provider
  indicates either is needed. Test both accounts, permitted edits and
  the stale-session path. Keep provider connection actions gated until
  their respective operational acceptance.

### Countries, languages, currencies and legal documents

The browser imports `contracts/markets/catalog.json` for its country,
language and currency selectors. FastAPI exposes the same source through
`GET /api/v1/settings/catalog` (`getSettingsCatalog`). Render the catalog as searchable
code and label pairs. Keep the saved country as an ISO alpha-2 code and the
language as a two-letter code. `ui_translation_languages` reports actual app
text coverage. The current application text is English. A preference may be
used for formats supported by the client, and other app translations remain
unavailable until translated and reviewed. Country, language and currency
preferences never change the `GET /api/v1/settings/markets` release gate.

The backend supports calculation previews for currency entries with
`draft_calculation: true`. Show the server's amounts using the returned
precision. Keep precision-free entries searchable and unavailable for
pricing. The new cloud draft storage proposal supports every priceable
currency after the migration and UI cutover. Personalized PDF templates use
the same currency precision. The old partial save path still supports PHP,
USD and EUR. Use the complete API when configured and keep unavailable storage and export
actions clear before a user starts a draft.
The payment and issuance capabilities continue to come from the existing
service flags. Test zero, two, three and four minor-unit digits and a code
without precision. Do not use browser arithmetic to convert or round values.

The Terms of Service, Privacy Policy and Data Retention Policy now use
`2026-12-08-review.5`. The web and Apple renderers read the same API. Display
the existing review-draft label and the API's version. Use an accessible
empty/error state if a document is unavailable. Public policy activation
requires controller identification, contact, retention schedule and qualified
approval. Verify access to all three documents by deep link, keyboard and
with larger text.

### Complete draft PDF download

`POST /api/v1/templates/{template_id}/draft.pdf?orientation=portrait`
(`exportDraftPdf`) accepts `DraftContent` or the existing simple
`InvoiceDraft` body. To export all saved fields, use the typed
`DraftContent` returned as `snapshot.content` or produced by
`lib/cloudDrafts.ts` from the editor. Send the verified workspace/session
headers. Use an applicable server template ID such as `VAY-001`. A premium
catalog ID requires a verified entitlement.

On 200 the API returns an `application/pdf` attachment with a fixed safe
filename and `Cache-Control: no-store`. Read bytes only after checking its
status and MIME type. The result is a provisional draft. It embeds a valid
prepared PNG, payer and sender fields, dates, branding labels, payment
instructions, custom fields, and totals calculated on the server using the
draft invoice engine. Keep an accessible browser print action for HTTP 422
when the embedded Latin, Greek and Cyrillic font cannot represent the
content or when a custom vector layout needs the browser renderer. On 503
leave the draft untouched and offer print or retry. A 401 or 403 requires
the existing identity or entitlement flow.

Acceptance uses synthetic fixtures. Verify an exported PDF on 50-line,
mixed-tax, fixed and percentage discount, valid large logo, and Unicode
examples. Confirm the last line, unbroken totals, date fields and the
provisional label on every page. Grant native file share only after the
device-side secure file flow has been tested. Browser layout fidelity is
the acceptance reference for personalized vectors and unsupported scripts.


### Personal Home summary

When `GET /api/v1/capabilities` returns `personal_summary_configured: true`,
call `GET /api/v1/personal/summary?period=30d` (`getPersonalSummary`) with
the bearer session and `X-Vayad-Workspace: personal`. Query values are
`7d`, `30d` (default) and `90d`. The response uses `PersonalSummary`
and `PersonalCurrencySummary` from the generated schema.

```json
{
  "starts_at": "2026-11-08T12:00:00Z",
  "as_of": "2026-12-08T12:00:00Z",
  "personal_client_count": 1,
  "currencies": [
    { "currency": "KWD", "complete_count": 1, "legacy_count": 0, "provisional_total": "2.468" },
    { "currency": "PHP", "complete_count": 0, "legacy_count": 2, "provisional_total": null }
  ]
}
```

The offset-aware window measures elapsed time and uses the creation time of each current revision.
Personal client count is account-wide. Show a separate row or card per
currency, preserve precision, and label amounts as provisional drafts.
`null` means there were no complete drafts to total in that currency.
Legacy drafts contribute a count only. Never sum currencies or use these
values for issued, collected, or overdue amounts. An empty currencies array
is valid. On 401 or 403 clear private values and use the existing session
or MFA recovery. On 422 explain that the summary exceeded its limit. A shorter
period can help with the draft-window cap. The account-wide client count limit
is independent of the period. On 503 preserve the unavailable state and allow retry. Ignore responses from an earlier account.
