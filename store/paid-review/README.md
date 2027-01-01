# Vayad Premium submission copy

**For review only.** These English fields have not been saved in either store. The [existing gallery and Free listing](../README.md) stay separate. Hold publication until [signed checkout verification](../../docs/vayad/play-billing-sandbox.md#release-acceptance-record--29-december-2026), independent reviewer access and approval of the exact build.

## App Store Connect

- Use [description.txt](app-store/description.txt) for the English Description when the Premium release is approved. Keep the standard Apple license, Privacy Policy and service terms URLs on their own lines in **every** language. Include the license in the Description even when the link is also visible inside the app. Save, reopen, then [check the saved version and every localization](../../docs/vayad/apple-review.md).
- Use the App Store fields in [products.json](products.json). Both durations provide the same service. Arrange the monthly and annual products at the same level in one subscription group. Compare the real product IDs and durations with the [server catalog](../../docs/vayad/store-test-builds.md). Check purchase options, including business and school multiseat availability, against the single-account entitlement. The three-account device limit does not grant seats.
- Attach a private App Review screenshot for each subscription. Use the final app with the actual store product visible, including its localized price, period, renewal language, Restore, Terms of Use and Privacy Policy links. Keep customer information and review credentials out. This is separate from the public gallery. Check which first-time products must accompany the app version for review.
- Use the [Apple subscription fields](https://developer.apple.com/help/app-store-connect/reference/in-app-purchases-and-subscriptions/auto-renewable-subscription-information/) and [in-app purchase display fields and screenshots](https://developer.apple.com/help/app-store-connect/reference/in-app-purchases-and-subscriptions/in-app-purchase-information/) as references.

## Google Play Console

- Use [full-description.txt](google-play/full-description.txt) for the English full description after approval. Use the Play fields in [products.json](products.json) for the name and benefits. Compare each monthly and annual base plan, renewal period and region with the installed Play internal build.
- Check the price and billing period shown by Google Play in the intended country. Avoid price or trial claims in benefit labels. See [Google’s subscription setup](https://support.google.com/googleplay/android-developer/answer/140504).
- Verify repeat access from a clean installation with an ordinary, dedicated [review account](../../docs/vayad/store-review-access.md). Use a separate login without a complimentary grant for checkout, restoration and expiry.

## Screens for public listings

The [Store pictures workflow](../../.github/workflows/store-pictures.yml) keeps the fictional Premium account's template gallery in `store-designs-iPhone` and `store-designs-iPad`. Use only the `designs.png` capture from each successful job. The separate `store-screens-*` artifacts still contain only Free images. The corresponding Android interface captures are `store/build/android/regression/phone-designs.png` and `tablet-designs.png`. Generate them with `VAYAD_TEST_BUILD=1 npx playwright test --config store/android/playwright.config.ts` on an isolated checkout with the locked dependencies. Review the layout against signed builds before submission.

Keep screenshots of store prices and billing periods private to App Review. Never substitute the simulator design grid, a simulated receipt or the developer's complimentary subscription for a working store product.

## Evidence required for both

Run `python3 tools/store_check.py` for the wording and asset checks. Before using these files, compare each claim with the installed build, verify screenshots at store sizes, confirm agreements, territories and localized prices, check privacy disclosures and test the cancellation and refund paths with the store provider. Record the build identifier and results in the private release record. Keep test receipts, login details and customer data out of Git.
