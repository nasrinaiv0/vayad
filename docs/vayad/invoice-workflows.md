# Vayad domain workflows and template catalog

> **Owner decision, 26 December 2026. Vayad makes real invoices.** "Remove these draft, estimates … Make Vayad use real
> things." Nobody reads "draft" or "estimate" any more, on a screen, on paper, in a message or in a store.
> The [design](../superpowers/specs/2026-12-26-real-invoices-design.md) has every rule. The rest of this page is the approved
> direction, which goes further than what is built.

## What an invoice is today

This is a personal account's invoice, on the web, Android, iPhone and iPad.

| | |
| --- | --- |
| On paper | "Invoice" or the person's own title of up to 40 characters, the number, the invoice date, the due date and **Total due**. The PDF, the message and the file name (`invoice-INV-0103.pdf`) use the same words, from `services/api/invoice_words.py` |
| Number | Filled in by itself: INV-0103, then INV-0104, in the person's own way of writing. One number belongs to one invoice of an account. `20261226010000_real_invoices.sql` keeps that true when two devices save at once |
| State | Due, Overdue, Paid or Archived, from the payments the person recorded. Vayad doesn't see bank accounts and never says "paid" by itself |
| Sending | The person sends it in the app the client uses. Vayad gets the text and the PDF ready and never says it was delivered |
| Reminders | The person starts them for chosen invoices. Each one is ready on its day, and the person sends it. See [message channels](message-channels.md) |
| Repeating | Every day, week or month. A repeated invoice gets the next number by itself and is not sent by itself |

**One limit, said once in Settings, Help and the terms:** Vayad doesn't register invoices with a tax authority, so people
check what their country asks an invoice to show. The paper never says it: it is the person's document. An accountant's and
a lawyer's check is still open.

Business workspaces and their issuing of invoices stay switched off. Names in code, tables and addresses stay as they were
(`draft_id`, `DraftContent`, `/personal/drafts`), so installed apps keep working. A page in this folder that says "draft" means
that code, or describes an earlier time.

## Invoice lifecycle
This is the direction for business workspaces.

Select authorized client and workspace; choose a template; add items, units, amounts, discounts, taxes, notes and payment terms; review deterministic totals; approve/finalize with atomic number and immutable issuance snapshot; export/send; reconcile payments; correct via lawful credit/void/amendment process. Separate issuance, delivery and payment states. Overdue can overlap with partially paid. Do not infer delivery from opening a native share sheet or payment from a client redirect. Record verified delivery/payment evidence and idempotent events.

## Exports and sharing
Initial target: PDF, DOCX, XLSX, PNG, JPEG, CSV, print and secure links. Later ZIP, PDF/A, UBL/XML, JSON and ODT/ODS subject to compatibility and jurisdiction. Keep editable exports clearly distinct from authoritative issued documents. Deterministic, isolated generation; document checksums, page-break validation, safe filenames, MIME types, short-lived scoped access. Use native share targets and supported Web Share capability; download/copy-link fallback. Do not guarantee every installed app accepts every format. Android scoped content URIs; avoid leaking file paths. Direct email, accounting, cloud and payment integrations are separate OAuth/provider scopes and require explicit authorization.

## Template catalog
Target 240+ specialized categories and 2,400+ original or redistribution-authorized templates, at least ten genuinely distinct use cases per category. Initial staged target of 400. Families: hospitality, food/beverage, retail, ecommerce, construction, automotive, transportation, professional, creative, technology, healthcare, beauty/wellness, fitness, education, real estate, events, agriculture, manufacturing, home services, travel, financial services, energy/utilities, organizations and personal/freelance. Research ten distinct examples per category using permitted public sources (e.g. FreshBooks, Canva, Adobe Express, Zoho, QuickBooks, Smartsheet, Xero). Respect terms, robots and copyright; record provenance and licenses; never scrape private records or copy third-party designs without rights. Exhaustive research is not yet complete. Store category schema, versioned fields, style tokens and reusable render components, not duplicated application screens. Validate locale, currency, regional required fields, accessibility, multi-page rendering and calculations. Enable search, favorites, preview and customization.

## Clients and automation
Client detail includes collected/issued/outstanding/overdue, payment lag, history, daily/monthly/yearly analytics, contact/tax details as necessary, preferences, notes, attachments, statements and authorized exports. Minimize personal data. Recurring invoice and reminder schedules use a durable queue, explicit time zone, cancellation and retry/idempotency. Preapproved automation policies restrict workspace, recipients, actions and limits; pause on policy/version drift. AI supports creation, scanning/OCR, voice, template selection, summaries and drafting; never invent tax, customer, amounts or payments. Show proposal and require approval for consequential actions unless covered by a valid preauthorized policy. Manual fallback always available.

## Python and TypeScript domain contract
Implement authoritative financial rules and invoice state transitions in typed Python domain services, using Decimal or validated currency minor units. FastAPI/Pydantic validates all incoming requests; database transactions enforce concurrency and numbering. Python workers render documents, scan untrusted files and execute authorized durable jobs in bounded isolation. Version template definitions and rendering manifests. The strict TypeScript UI consumes generated OpenAPI client types and treats an amount it works out while someone types as provisional until the API has checked it. Use contract tests, golden invoice fixtures, exact totals across export formats, concurrency/idempotency and job replay tests. Avoid duplicating domain logic in TypeScript. AI proposals never bypass the Python authorization and validation layer.

## Progress and review record
2026-12-06: verified repository access and initial base e289cac514b24f4376b9332564f9575743ea239b. Recovered workflow specification and incorporated the requested Python/TypeScript boundary. Documentation only; no runtime, template acquisition, compliance certification or independent review completed. Logo pending. Exact-head CI required where configured; no checks means unverified.
