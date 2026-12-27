# Languages and countries

The owner, 25 December 2026: "make vayad available translated to all languages available including bisaya, and add more countries in the settings".

## Today
- The app is in English only. The language setting changes dates and numbers, and offers 184 languages it can't show.
- The country list holds 249 countries and territories, but the picker stops after 80 rows until someone types, and the page shows a card for the Philippines only. So it looks like few countries. Choosing one changes nothing a person can see.

## What a person gets
1. **Language.** One list, each language in its own name, the device's language first. Languages with a translation change the whole app. Bisaya is listed as "Cebuano (Bisaya)" and found under both names. A language without a translation is not offered as an app language. It stays available as a format for dates and numbers.
2. **Country.** Every country and territory, no cut-off, the ones used before and the device's on top, search by name in the app's language, English, or code. Kosovo is added. Choosing a country shows what Vayad would set with it (currency, date order and, when it has a translation, the language) and one button, "Use these". Nothing changes silently, and saved drafts keep their currency.
3. **An honest line per country.** Vayad makes invoices everywhere and doesn't register them with a tax authority in any country. The page says so for the chosen one. (Changed on 26 December, see [real invoices](2026-12-26-real-invoices-design.md).)

## Rules
- The English text is the key: `t('Save invoice')`, `t('{count, plural, one {# invoice} other {# invoices}}', {count})`. English needs no file.
- One file per language in `contracts/languages/`, shared by the website, Android and iPhone. The Apple string catalog is made from it by a tool.
- The language is loaded before the app starts, so text in constants is right too. Changing it reloads the page after everything typed has been saved.
- Never translated: what people typed, client names, invoice numbers, Vayad, Aries, app names, and stored codes.
- Money, dates and totals are formatted by the same code as before. A translation never touches a number.
- Terms, privacy policy and retention stay in English, with a line in the reader's language that says so, until a professional has translated them. A translated consent button must say exactly what the English one says.
- Arabic, Persian, Hebrew and Urdu run right to left. Invoices, code fields and the automation map keep numbers left to right.
- Nunito has no Arabic, Indic, Thai or East Asian letters. Those use the device's own font, with a line height that fits their marks.
- The narrator speaks English. In other languages the film shows its captions and no sound button, until that language has a voice.
- Aries answers in the language someone writes in, and starts in the app's language.

## How a translation is made and checked
Every text is collected with the place it appears. A translator works from that list and a word list (invoice, reminder, due, overdue, paid), then a second reader who hasn't seen the first one's notes translates a sample back. A program refuses a file with a missing or changed placeholder, a wrong plural form, an empty text, or a button text that is much longer than the English. The app is then photographed at 320 px in the longest and the tallest languages and from right to left. The translations are made by a computer, and Settings says so and offers "Report a wrong word". A person who speaks the language should read them before the store listing offers that language.

## Order
1. Text tools, the pickers and the country data, while the redesign is still being built.
2. The redesign is finished first, because translating text that still changes means doing it twice.
3. All texts are wrapped and collected, then translated: first Cebuano, Filipino, Spanish, Portuguese (Brazil), French, German, Italian, Dutch, Polish, Russian, Ukrainian, Turkish, Arabic, Persian, Urdu, Hindi, Bengali, Indonesian, Malay, Vietnamese, Thai, Chinese (simplified and traditional), Japanese and Korean. After these, every further language whose translation passes the same checks.
4. Invoice labels in the client's language, on the screen, in the email and in the PDF. The PDF needs a font for each script, so it comes last. US Letter paper belongs to the same step: today every PDF is A4.
