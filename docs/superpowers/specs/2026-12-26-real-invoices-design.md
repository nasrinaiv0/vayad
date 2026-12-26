# Real invoices

**Owner's decision, 26 December 2026:** "Remove these draft, estimates … Make Vayad use real things. Users must feel legit and not just draft or estimate; it should show what they want." And: "Why no clients showing here?"

Vayad used to call every document a draft estimate. From now on it makes invoices, and it says what is true about each one: due, overdue or paid.

## What people see
- The page says **Invoice**, the invoice number, the invoice date, the due date and **Total due**. No line says "draft", "estimate", "not a tax invoice" or "no payment obligation". The same words are used on Standard and Premium paper, in the PDF, the email, reminders and on every device.
- The printed title is the person's own: "Invoice" unless they choose "Tax invoice", "Billing statement" or their own words, up to 40 characters. A new invoice starts with the title of the last one.
- The next number is filled in: INV-0103 is followed by INV-0104. The way of writing is the person's own. A year at the end isn't counted: 12/2026 is followed by 13/2026, and 5/12/2026, number, month and year, by 6/12/2026. The web app and the database hold the same rule. One number belongs to one invoice of an account; a second one is refused with a clear message.
- **Invoices** is one list with Due, Overdue, Paid and Archived. The states come from the payments the person recorded.
- A repeated invoice gets the next number by itself.
- Automation starts for real: "Start reminders" makes a reminder plan for each unpaid invoice of the chosen clients.

## What stays true, and where it is said
Vayad does not register invoices with a tax authority, such as the BIR in the Philippines. Settings, Help and the terms say it once: "Vayad doesn't register invoices with a tax authority. Check what your country asks an invoice to show." The paper never says it, because it is the person's document. An accountant's and a lawyer's check is still open.

Business workspaces and their issuing of invoices stay switched off, as before. This change is only about personal accounts.

## Names in the code
Names in code, tables, API fields and routes stay (`draft_id`, `DraftContent`, `client_estimates`, `/personal/drafts`). Only what a person reads changes. That keeps the installed apps working.

## Service
- `DraftContent.document_title`: optional, up to 40 printable characters, left out when it is empty, so older saved invoices keep exactly their bytes.
- `invoice_words.py` is the one source of the title, the name ("Invoice INV-0103") and the file name (`invoice-INV-0103.pdf`).
- `20261226010000_real_invoices.sql`: the next number, one number for one invoice, numbers for repeated invoices, and the list. Saving, paying, deleting and repeating share the account's lock, so two saves can't take the same number.
  - An invoice that keeps its number is never refused, also where two invoices had the same number before this rule.
  - The daily run waits for locks for at most two seconds in all. It then makes the invoice without a number, and the person sees "No number".
- `20261226011000_daily_run_for_everyone.sql`: the next number passes over one that is taken (after 5/2020 and then 5/2019 comes 5/2021, because 2019 is not read as a year). Every schedule runs on its own: one that fails is left out, said in the log and tried again the next day.
- `20261226012000_paid_and_archived_invoices.sql`: an invoice keeps its currency once a payment is recorded, because a payment has only an amount. The save is answered with 422 and "This invoice has recorded payments. Keep its currency, or remove the payments first.", which the apps show as it is. An archived invoice stays in the archive when it is saved again.
- `GET /api/v1/personal/invoices?state=all|open|overdue|paid|archived&today=…&find=…&after=…` returns 50 at a time. `GET /api/v1/personal/invoices/next-number` returns the number.
- A used number is answered with 422 and "This invoice number is already used. Choose another one." After 409 the apps from before this rule would send the same number again.
- Numbers that went out before the account counted, or unsaved, are counted on the device. The higher of the two counts wins.
- A repeated invoice is made without a number when its number can't be reserved or would be longer than 80 characters. One account can never stop the daily run.

## Order of a release
The database update goes first. The version that is live today keeps working with it: it doesn't send a title and does not know the two new requests. Its only change is that a used number is refused. It shows its general message for that, and a new invoice that was refused asks with the same number again until the page is loaded anew. So the merge follows the database update within minutes.

**The way back.** Until somebody saves an invoice with a title of their own, the version before this one can come back. After that it can't open those invoices, because it refuses fields it doesn't know. Then correct forward. Nothing is lost either way.
