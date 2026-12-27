# Legal readiness

Updated 26 December 2026 by Claude Code. The Terms of Service are published as version `2026-12-26.2`. The privacy policy, the retention policy and the deletion page are version `2026-12-26.3`. All are dated 26 December 2026. The owner decided on 23 December 2026 to publish them without the "Draft for review" label. No lawyer or accountant has reviewed them, and the `published` status is not evidence of a legal review. The working papers are held by the owner, outside this public repository.

## Version 2026-12-26.3

Only the privacy policy, the retention policy and the deletion page. On iPhone and iPad, an unfinished reminder plan stays on the device until sign-out, and a client can be deleted there. The terms didn't change, so nobody has to agree again.

Each document has its own version now. `test_settings.py` keeps a fingerprint of every published text and fails when the words change without a new version.

## Version 2026-12-26.2

The owner decided on 26 December 2026 that Vayad shows people an invoice, without "draft", "estimate" or a disclaimer on the page. The texts follow:

- **The terms say once what the page no longer says.** Vayad does not register or certify invoices with a tax authority such as the BIR, a title such as "Tax invoice" does not change that, and an invoice from Vayad is not an official receipt or proof of payment. Settings and Help say the same. `test_settings.py` keeps these sentences.
- **The person's own document.** They choose the title and the number, and a used number is refused. Whether the numbering meets local rules stays with them.
- **Reminders they planned** wait under Ready to send until they send each one. Vayad still does not send in other apps by itself.
- **iPhone and iPad:** chats now stay on the device, and saved records can be downloaded there.

**Still to confirm:** an accountant or lawyer should say whether an invoice without a disclaimer needs other words in the countries where Vayad is offered, first of all the Philippines.

## Version 2026-12-26.1

What changed for a reader:

- **One promise on time.** Every privacy request, deletion included, is 30 calendar days, or sooner where the law asks for it. It was 30 working days.
- **Rights by place.** The Philippines, the EU, EEA and Switzerland, the UK, California, other US states, Brazil, Canada, Australia and New Zealand, Singapore, and everywhere else. Anyone may use the common rights. The policy calls this a summary and claims no certification.
- **Reasons for using data**, in plain words, and a way to complain that is confirmed within 30 days.
- **New features.** Aries chats and terms, reports of AI results, payment methods with QR codes, messages opened in other apps, design changes and what stays on the device.
- **Who can see an account** inside NasrinAI, and what they can't see.
- Account deletion has a version and a date too. The date a reader sees comes from the version.

Two sentences are unchanged because the facts are missing: that provider contracts and periods are still being confirmed, and that record-specific periods are not set. The table names what the owner has to supply.

**Release this version together with** the privacy update (`20261225110000_privacy_cases.sql`), the new Aries chat and its Report button. The policy describes the pause while a deletion request is open, the wider download, the record of accepted terms, the daily clean-up and reports. If one of them stays behind, take its sentence out first.

## Confirmed

The owner supplied the DTI certificate on 23 December 2026. NasrinAI Software Development Service holds Business Name No. 8602834, with national scope, valid from 5 November 2026 to 5 November 2031. The certificate is held by the owner and stays out of this repository. It states that it is not a license to engage in business. With the owner's approval, the terms and privacy policy name the owner in full.

Plans will be sold monthly and yearly by in-app purchase. The app will show the price each store returns for the person's country, never a price written in our code. Vayad is for people aged 18 and over. The database is in Sydney, Australia (Supabase region `ap-southeast-2`, read from the live project on 22 December 2026), and API functions run in Washington, D.C. Resend and Google Workspace handle email.

The owner confirmed on 23 December 2026 that NasrinAI made the Vayad logo, the mascots and all other Vayad artwork. This does not cover the third-party fonts, icons and marks listed in `public/third-party-notices.txt`.

## Remaining work

| Owner | Work | Needed before |
| --- | --- | --- |
| Agent | Rehearse one account deletion from request to email, with Sign in with Apple withdrawn, then propose opening online requests | Store submission |
| Agent | Add contact deletion to the Apple app. The database update and the web action have been live since 23 December 2026 | Public launch |
| Agent | Deletion for workspace creators and rule approvers, keeping shared contacts | Shared workspaces |
| Agent | Legal hold and lawful expiry for issued invoices | Official invoices |
| Agent | Country and language codes from Unicode CLDR. Official Apple and Google sign-in marks | Store submission |
| Agent | The 14-day right to cancel, an online way to use it, and *Manage subscription* on every platform. Add them with the purchase feature, not before | Premium sales |
| Agent | Check whether AI pictures and texts need a mark a machine can read, and add it | EU launch of AI designs |
| Owner | Agree to the promise of 30 calendar days | This version going live |
| Owner | Accept and keep the data processing agreements of Vercel, Supabase, Resend, Google Workspace and OpenRouter, and note the countries where each one works. Then the policy can name them and add the "equal protection" sentence Apple asks for | Store submission |
| Owner | Look up how long Supabase keeps backups and Vercel keeps logs on the current plans. Then the retention policy can give periods | Final policies |
| Owner | Choose a public business address that isn't a home, for example a serviced office you may legally use, and a business phone number. Or decide not to sell in the EU and the UK at launch. Google can show the address once an app earns money, and removing it later may not hide it | Payments in the Play Console, trader status at Apple, Premium sales |
| Owner | BIR registration and local business permit, prices and any trial entered in both stores | Final policies |
| Lawyer | Contracting party, liability limit, governing law and venue, tax ID handling, registration with the privacy regulator | Final policies |
| Lawyer | The reasons for using data under EU, UK, Brazilian and Philippine law, the safeguards for data that leaves a country, and whether Vayad needs a representative in the EU or the UK | Offering Vayad in the EU, UK and Brazil |
| Lawyer | Whether the Philippine Internet Transactions Act asks for an address on the site, and which one will do. How the EU rules on marking AI content apply | Premium sales |
| Lawyer | The wording of the ready-made terms in the app and what Aries writes. Both are shown as general wording, not legal advice | Final policies |
| Accountant | VAT on plan sales, invoices for store sales, record-keeping period, invoice fields and software registration | Setting prices |

The answers for Apple's privacy questions and Google's data safety form, with the review rules, are in [the store guide](../../store/README.md#privacy-answers).
