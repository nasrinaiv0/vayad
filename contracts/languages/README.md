# Languages

`index.json` lists the languages Vayad can get, each in its own words. A language can be chosen
once it has a file here: `ceb.json` holds the English text and the Cebuano one, for every text of
the app. English is the key, so there are no separate names to keep in step.

```json
{"Save invoice": "I-save ang invoice", "{count, plural, one {# invoice} other {# invoices}}": "…"}
```

## In the code

- `t('Save invoice')`, and `t('Paid by {name}', {name})` with a value.
- `t('{count, plural, one {# invoice} other {# invoices}}', {count})`, never a word glued to a number.
- `<T text="Read the <terms>terms</terms>." tags={{terms: <a href="/terms"/>}}/>` for a link in a sentence.
- `t('Open', {}, 'noun')` when one English word has two meanings.

One whole sentence is one text. Pieces joined with `+` can't be put in the order of another language.

## The tools

| Command | What it does |
| --- | --- |
| `node tools/languages/wrap.ts [--write] FILE…` | Puts `t()` around what is certainly text, and lists what a person has to do |
| `node tools/languages/collect.ts --out FILE` | Lists every text, where it is, and how much room it has |
| `node tools/languages/check.ts [LANGUAGE…]` | Refuses a file with a lost value, link, name or plural form, or a button that is too long |
| `node tools/languages/directions.ts [--write]` | Lists what doesn't turn around from right to left |
| `node tools/languages/apple.ts --out FILE` | Writes the string catalogue of the iPhone app from the same files |

## Look at it before it is translated

In development, `localStorage.setItem('vayad.test-words', 'on')` makes every language in the list
choosable in Settings › Language & region. Without a translation it shows English with accents, 40%
longer, between brackets. A text without brackets doesn't go through `t()` yet.
`apps/web/tests/test-words.spec.ts` opens every page that way at 320 px, in both directions.
