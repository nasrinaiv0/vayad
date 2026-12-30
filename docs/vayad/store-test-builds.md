# Vayad checkout test builds

**Public sales stay off.** The owner needs to test the native checkout before publishing. Use an ordinary signed-in Vayad account and a separate store testing identity. A verified test purchase confirms the store flow only. It cannot change the live plan. Test paid features separately with a time-limited complimentary grant in the MFA owner console. Keep the store review account separate.

## 1. Configure the stores

| Store | Monthly | Annual | Required grouping |
| --- | --- | --- | --- |
| App Store | `com.nasrinai.vayad.premium.monthly` | `com.nasrinai.vayad.premium.annual` | Two auto-renewing subscriptions in one subscription group |
| Google Play | `monthly` | `annual` | Two auto-renewing base plans in subscription `vayad_premium` |

These are configurable defaults. They do not prove the products exist. Use the existing identifiers if different. Both applications use `com.nasrinai.vayad`. Set each plan's duration, prices, availability and localization in its store. Avoid trials, introductory offers and promotional base plans in this test. The native stores supply localized price strings.

- **Apple.** Confirm agreements and configure products in App Store Connect. Use a [TestFlight build and the Apple sandbox](https://developer.apple.com/documentation/storekit/testing-at-all-stages-of-development-with-xcode-and-the-sandbox). Configure a dedicated In-App Purchase key, separate from sign-in, revocation or upload credentials.
- **Google.** Link the Publisher API with subscription access restricted to Vayad. Enroll the purchasing Google account in **both** license testing and the internal track. Accept the opt-in link and install from Google Play with that account. [An internal track alone can charge real money](https://developer.android.com/google/play/billing/test). Stop if the purchase sheet does not identify a test purchase with a test payment method. Selecting a Vayad user cannot select or verify the Google account on the device.

## 2. Prepare the private server settings

Use the server-only section of [the environment template](../../.env.example). Never put these values in a public client variable, mobile bundle, issue, chat or checkout screenshot. The signed clients use the existing Vayad API origin. The hosted gate requires Vercel production and rejects preview and local targets. Test traffic is limited to explicitly named users. Legacy developer-only verifier entry points remain local.

- Set `VAYAD_STORE_TEST_KEY` to the base64 encoding of at least 32 random bytes. Keep it stable across redeployments and restores. It derives opaque, store-specific account bindings from verified identities.
- On each platform set `VAYAD_APPLE_TEST_USERS` or `VAYAD_PLAY_TEST_USERS` to a comma-separated list of up to 100 **Vayad account UUIDs**. No email, wildcard, shared login or guest entry. Keep each list empty until the corresponding store identities are ready.
- Under `VAYAD_STORE_APPLE_`, use the issuer UUID, ten-character key ID, private key PEM, numeric group identifier and a base64-encoded DER trust anchor from [Apple PKI](https://www.apple.com/certificateauthority/). Check the relevant Apple root fingerprint independently. The signing key stays on the server. Verify the sandbox server API configuration with [Apple’s token requirements](https://developer.apple.com/documentation/appstoreserverapi/generating-json-web-tokens-for-api-requests).
- Under `VAYAD_STORE_PLAY_`, use the service account email and private key PEM. The server obtains a short-lived Android Publisher access token. Grant only the Play permissions needed for [subscription lookup](https://developers.google.com/android-publisher/api-ref/rest/v3/purchases.subscriptionsv2/get) and [acknowledgment](https://developers.google.com/android-publisher/api-ref/rest/v3/purchases.subscriptions/acknowledge). Confirm the Google account on the device is a license tester.
- After provisioning, set only the intended platform's `VAYAD_APPLE_TEST_CHECKOUT` or `VAYAD_PLAY_TEST_CHECKOUT` to `1` for the approved deployment. Set it back to `0` and redeploy to stop new tests. Check pending transactions before removing users or changing credentials. A switch cannot dismiss a store sheet already open or cancel a subscription.

## 3. Verify the release

After the approved migration and deployment, verify the public app and both owner paths match the API revision. Test ordinary and suspended logins and an account outside the list. Use a new signed build from this branch. Earlier TestFlight 110.1 and Android bundle 109 do not have the checkout.

On iPhone and iPad, use the sandbox checkout in Plans. Confirm a localized price and period, open the license and privacy links, cancel once, then test a purchase and Restore Purchases. TestFlight and the server must both accept the test configuration.

On Android, open Compare plans from Your account. Only the installed app with an approved Play catalog shows test prices and Restore purchases. Select a period, check the full amount and confirm license tester status before opening Google Play. The server cannot verify the purchasing Google account until there is an order. **Cancel if the store shows a real payment method.** Check startup recovery and return from the background. An unavailable price must still allow restore. The web app and accounts outside the catalog remain in preview.

The two POST routes require a verified personal session. `/api/v1/store/catalog` returns only the selected platform's identifiers and opaque account binding when the gate passes. `/api/v1/store/verify` accepts Apple original and current transaction IDs or a Play purchase token. It reads the store each time. It checks Apple sandbox signatures and exact transaction IDs. It acknowledges a Play order only after verifying the test marker, product, base plan, order, time, active state and account. It rereads Play after acknowledgment. A lost response can be retried by restoring. Credentials and raw transaction data stay out of application logs, URLs sent to Vayad and the live entitlement table.

Record results in the [acceptance matrix](play-billing-sandbox.md#release-acceptance-record--29-december-2026). Include version, build, commit, OS, time, account type and outcome without personal identifiers. Test wrong accounts, interrupted confirmation, rejection, pending, restore, expiry and revocation. For a non-test Google order, stop testing and handle cancellation and refunds through Google. Apple handles its own cancellations and refunds.

## Before commercial checkout

The [subscription rollout guide](store-lifecycle.md) covers the separate production catalog, signed provider notifications, reconciliation and recovery. A test acknowledgment or a complimentary grant cannot certify a live renewal, cancellation, refund, linked purchase or restore. Reserved test identities stay out of commercial checkout even if a test switch is turned off. Keep commercial checkout, public submission and production writes on hold until approved.
