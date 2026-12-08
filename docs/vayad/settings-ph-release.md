# Vayad Settings and Philippines release review

For later MFA and web branding work and the current production baseline, see [the production-readiness continuation](settings-production-readiness.md).

Codex continues the owner-authorized Settings implementation on `codex/workspace-settings` from `a1b403f`. The owner selected the Philippines first. The reference layout and existing draft workflows are the baseline. Keep all release operations isolated from production.

## Implementation and acceptance

- Publish versioned review drafts for the Terms, Privacy Notice and Data Retention Policy through the Settings API. Regional availability comes from the service. Unknown or unapproved markets cannot unlock tax issuance or payments.
- Add first-party privacy request intake and visible progress. Limit intake to authenticated requesters, disclose who can see a request, support cancellation before review, and leave actual account deletion to the reviewed operator process. Keep intake disabled until the operator and privacy contact are ready. Test role isolation, retries, invalid transitions, and behavior when intake is off.
- Add client Settings actions for current and other sessions, presentation preferences, and draft-only features with honest scope. Verify the typed web contract and isolated browser, Python and database suites. Apple and Android distribution require their respective native release evidence.

## Philippines release requirements

| Area | Evidence required before release | Primary authority |
| --- | --- | --- |
| Tax invoicing | Confirm taxpayer class, required invoice fields including applicable withholding disclosures, numbering and corrections, electronic issuance permit where required, supplier accreditation applicability, and the retention schedule with Philippine tax counsel or a CPA. Preserve draft markings until approved. | [BIR regulations](https://www.bir.gov.ph/2026-Revenue-Regulations), [BIR circulars](https://www.bir.gov.ph/2026-Revenue-Memorandum-Circulars), [RR 7-2024](https://bir-cdn.bir.gov.ph/BIR/pdf/RR%20No.%207-%202024.pdf) |
| Privacy | Confirm controller/processor roles, lawful bases, data inventory, recipients and transfers, contact and complaint route, retention dates, backup handling, rights intake and operating procedures. Verify the facts of every disclosure with the responsible privacy officer and counsel. | [Data Privacy Act](https://privacy.gov.ph/data-privacy-act-/), [Implementing rules](https://privacy.gov.ph/implementing-rules-regulations-data-privacy-act-%202012/), [NPC rights guidance](https://privacy.gov.ph/data-subject-rights/) |
| App stores | Verify account-deletion access where applicable, backend completion, web request route for Google Play, store privacy disclosures, permissions, and billing. Confirm scope against the exact submission. | [Apple account deletion](https://developer.apple.com/support/offering-account-deletion-in-your-app/), [Google Play user data](https://support.google.com/googleplay/android-developer/answer/10144311), [Google Play deletion](https://support.google.com/googleplay/android-developer/answer/13327111) |

Each additional jurisdiction needs its own review of tax, e-invoicing, privacy, consumer protections and payment eligibility. Select markets separately from device currency and presentation language. A locale preference never changes a workspace's legal status. No review or approval from an authority is implied by this matrix.

## Privacy request operations

Intake starts closed. Before an approved environment enables it, assign a named privacy operator with the limited `vayad_privacy_reviewer` role through the database administrator. Confirm monitoring and escalation, a published privacy contact, legitimate requester verification, a response channel, processors, legal holds and purge procedures. Enable only after testing the process end to end. Disable new intake if operators are unavailable. Existing requests remain visible to their requesters when intake is closed.

Reviewers move a received request into review, then mark it completed after the requested action or closed after communicating the applicable reason. The private preflight reports active sessions, workspace ownership and retained approvals. The proposal permits account-deletion completion only after Auth identity removal clears the requester reference. Verify identity, retention and legal holds, follow the approved Auth deletion procedure, then confirm the result using the agreed communication channel. Establish and enforce a reviewed retention period for the minimal queue record before release. [Operator procedure](production-runbook.md)

For safe forward recovery, close intake and retain all existing requests while triaging. If rollback requires removing the table, export the outstanding queue to the approved restricted review location and confirm it can be processed before removing any request data. No live operator grants, intake activation or production migration are part of this change.

## Feature boundaries

- Available in the web candidate: reviewed-market status, policy drafts, sessions revocation, a browser-local draft sender, font selection, privacy request workflow when configured, clearer billing and support panels, and payment-provider filtering. The web composer and dock overlay the scroll content with a progressive frost and honour reduced transparency.
- Live issuance, provider connections, recurring jobs, push and email delivery, MFA enrollment and enforcement, biometrics, final account deletion, and approved legal policies remain release work. Template entitlement, logo storage, native parity and support routing also require their respective dependencies or approval.

## Local verification

The locked Vite build, TypeScript, mypy and Ruff passed. The API suite passed 66 tests. PostgreSQL exercised a fresh install and an upgrade from the prior workspace-defaults migration, including default-off intake, duplicate submissions, cross-account denial and valid status transitions. The migration SHA-256 is `3ad750b75d70577a9bdf220449751ce972ec30fc8ca8f481e8ad96c8929028f5`.

Chromium checked mobile scroll-under geometry, the last actionable control, reduced transparency and policy drafts. A separate browser case verified authenticated deletion requests and cancellation with a simulated intake operator. Runtime captures for 390 × 844 web Settings are in the isolated workspace. The Apple Settings changes in this stack still require Xcode and native runtime evidence.

## Expanded evidence for draft, financial and native acceptance

| Scope | Evidence required | Accountable review | Official source |
| --- | --- | --- | --- |
| Philippines tax and records | CPA sets taxpayer classification, applicable EOPT/BIR rules, mandatory disclosures, correction/void series, retention and whether e-invoice generation or transmission is required. Verify the exact tax rules applied to representative registered business classes before entering market clearance. | Philippine CPA and tax counsel | [BIR regulations](https://www.bir.gov.ph/2026-Revenue-Regulations) · [RR 7-2024](https://bir-cdn.bir.gov.ph/BIR/pdf/RR%20No.%207-%202024.pdf) |
| Privacy controller and processor | Publish versioned controller name, purpose, lawful basis, app categories, provider/region and support contact. Include session and profile data, draft media, backups, invoices, payment events and any mail connection. Validate domestic and cross-border processing responsibilities and contracts. | Privacy officer and counsel | [Data Privacy Act](https://privacy.gov.ph/data-privacy-act-/) · [NPC implementing rules](https://privacy.gov.ph/implementing-rules-regulations-data-privacy-act-%202012/) |
| Export, account deletion and retention | Run rights requests through verified intake and completion. Confirm identity removal and session revocation, applicable tax records and legal hold exclusions, purge deadlines for device copies and backups, and direct export fallback for larger accounts. | Privacy officer, database operator and Codex | [NPC data subject rights](https://privacy.gov.ph/data-subject-rights/) |
| Breach and payment incidents | Assign incident roles. Counsel verifies notice triggers and deadlines, regulator/customer contacts and evidence preservation. Review PayMongo/Maya responsibilities, chargebacks, settlement and data sharing after approved onboarding. | Privacy officer, operations, provider and counsel | [NPC circulars](https://privacy.gov.ph/npc-circulars/) · [BSP payment systems](https://www.bsp.gov.ph/Pages/PAYMENTS%20AND%20SETTLEMENTS/NationalPaymentSystemsAct.aspx) |
| Apple platform | April 2026 submission rule requires Xcode 26 or later plus the matching platform SDK or later. Recheck the active rule at upload. Review the packaged required-reason manifest, data labels, encryption declarations, in-app deletion and current billing terms for digital entitlements. | Codex, owner and privacy officer | [Apple upcoming requirements](https://developer.apple.com/news/upcoming-requirements/) · [App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/) · [Apple account deletion](https://developer.apple.com/support/offering-account-deletion-in-your-app/) |
| Google Play | Recheck the effective target SDK for new releases and updates when the Play Console submission is planned. Validate Data Safety, an in-app and web account-deletion request path, permissions, applicable billing and identity/location disclosures. | Codex, owner and privacy officer | [Google Play target API](https://support.google.com/googleplay/android-developer/answer/11926878) · [Google Play Data Safety](https://support.google.com/googleplay/android-developer/answer/10787469) · [Google Play account deletion](https://support.google.com/googleplay/android-developer/answer/13327111) |
| Accessibility | Test keyboard and screen reader completion of sign-in, draft recovery, manual entry, review and export. Include focus, contrast, motion restrictions, mobile text scaling and native assistive technologies. Counsel confirms applicable market obligations. | Claude Opus and independent accessibility reviewer | [WCAG 2.2](https://www.w3.org/TR/WCAG22/) |

Policy text remains a review draft until the corresponding review is recorded.


The Settings API exposes version `2026-12-08-review.5` with the
`review-draft` status. The version covers draft-only boundaries,
template and PDF sharing, personal summary calculations, opt-in generic
AI help, provider roles, and records retention. Before an approved
policy publication, reconcile it against deployed data flows, populate
the controller contact and processing details, review billing and closure
terms, and record qualified Philippine counsel and privacy officer approval.
