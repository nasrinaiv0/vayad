# Settings locale and currency data

The catalog defines the 249 ISO 3166-1 countries and territories and Kosovo, 184 two-letter
language choices, and 178 current ISO 4217 entries. These are selection
and display data. App text coverage, storage capability and regulated
market availability are declared independently by the Settings API.

Country and language membership comes from iso-codes 4.18.0, using the
ISO 3166-1 alpha-2 codes and the ISO 639-2 entries with alpha-2 references.
English display names are from Unicode CLDR 49.0.0. The Bihari language
group uses the ISO registry's English label because the CLDR package omits
that entry. Kosovo has no ISO code. `XK` is the user-assigned code that CLDR, the
European Union and banks use. The Unicode license and notices are included with the data.

Currency codes, names and minor-unit precision come from SIX, the ISO 4217
Maintenance Agency. This release uses list one, published September 17, 2026.
Its SHA-256 is
`33139b438657d1cee116ba737807ea71d19d6de4b90f799a09c56f0cc6a1b0ff`.
Entries without published minor units have `null` precision and are shown
for reference. The draft calculators accept the 165 entries with a defined
minor-unit count. The catalog includes current ISO currency and fund codes,
which have separate settlement rules and may lack merchant support.

[Unicode CLDR](https://github.com/unicode-org/cldr-json) · [iso-codes](https://salsa.debian.org/iso-codes-team/iso-codes) · [SIX currency code lists](https://www.six-group.com/en/products-services/financial-information/data-standards/currency-codes.html)

Regenerate with local copies of the official files and the extracted CLDR
English `main/en` directory. Keep the version, checksum and tests in the
same review. The generator does not access the network.

```sh
python3 tools/generate_market_catalog.py /usr/share/iso-codes/json \
  /path/to/cldr/main/en /path/to/six-list-one.xml
```

The generator validates precision against the immutable tracked currency migration before writing the catalog. For a precision change, author and review a new forward migration and pass its path with `--currency-migration`. Never rewrite historical SQL.

## What a country suggests

`regions.json` says for each country and territory which money is legal tender, how a short date is
written, which languages people use there, most used first, and the calling code. It only fills in a
suggestion that a person confirms. It says nothing about taxes, payments or where Vayad may be sold.

Currency, language and date data come from the npm packages `cldr-core` and `cldr-dates-full` 49.1.0
(Unicode License V3, included here). Calling codes come from the metadata of `libphonenumber-js`
1.13.19 (MIT), which is built from Google's libphonenumber (Apache License 2.0). Antarctica has no
money and seven uninhabited or tiny territories have no calling code.

```sh
python3 tools/generate_regions.py /path/to/cldr-core /path/to/cldr-dates-full \
  /path/to/libphonenumber-js/metadata.min.json
```
