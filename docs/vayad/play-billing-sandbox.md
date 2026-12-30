# Apple and Google billing tests

For the current hosted path, use [checkout test builds](store-test-builds.md). The local verification record below covers the earlier debug-only implementation. The production app identifier is reserved for authorized TestFlight and Play license-test checks.

## Historical local verifier

Before implementation, Codex on 6814b31. BILL1 is missing provider verification. Implement the server-side Google Play test-purchase read path only. Reuse the bounded HTTPS transport, one fixed Vayad debug package, owner-supplied product and base-plan configuration, and a server-derived opaque account binding. Exercise lifecycle and untrusted data with synthetic responses. No new endpoint, database grant, client trust, Google call, paid execution or customer communication. No sandbox receipt may ever populate the live subscription table. Apple transactions, production Play, acknowledgment, store-side refunds and verified account reconciliation remain separately gated.

Official references checked on 19 December 2026 include [subscriptionsv2.get](https://developers.google.com/android-publisher/api-ref/rest/v3/purchases.subscriptionsv2/get), [SubscriptionPurchaseV2](https://developers.google.com/android-publisher/api-ref/rest/v3/purchases.subscriptionsv2), [lifecycle](https://developer.android.com/google/play/billing/lifecycle/subscriptions), [billing security](https://developer.android.com/google/play/billing/security) and [testing](https://developer.android.com/google/play/billing/test). Google uses the same API for test purchases. Only a testPurchase marker in an authenticated Publisher response identifies sandbox evidence.

## Acceptance before commit

Verified in isolation for synthetic reads only. The new 41 cases passed as part of the locked API suite. The server rejects mixed or linked purchases, unknown states, redirects, oversized and ambiguous responses, partial catalog matches and non-test purchases. Provider errors expose no identifiers. A test decision is in memory only. Use a server-generated account binding and a trusted clock. Test access requires verified evidence including an acknowledged order. Cancellation preserves test eligibility to the paid-through date, subject to the latest provider observation. Grace is limited to the provider expiry. No pending, paused, held or expired state has test access.

Production disabled. Obtain an owner-approved test package registration matching the debug application ID, monthly and annual catalog, restricted Publisher access, test accounts and a verified client-to-server account binding before a real sandbox test. No price, free trial, registration or access token was provisioned. Do not route a client response through this interface or persist its result as a real account entitlement. Review production verification, replay and cross-account protection, acknowledgment, notification ordering, refund/revoke and linked-token handling separately.

## Development boundary

Only an explicitly local process with VERCEL_ENV set to development, no hosted VERCEL marker and no conflicting target environment can make this call. Both the assessment and transport check the boundary. Tests use a mock connection factory. No credentials are needed. Fractions smaller than a microsecond advance to the first representable clock tick on or after that boundary. This keeps the start inclusive and the end exclusive.

## Restore a test purchase

Use a freshly authenticated principal and a dedicated random server key of at least 32 bytes with `sandbox_account`. Only the corresponding opaque store value goes to the purchasing client. Keep this key stable across sessions. Rotation without a migration will invalidate previous bindings. `PlaySandbox.restore` derives the expected account again and reads Publisher on every attempt. A token identifies what to look up. It cannot establish ownership. Reject replacement and deferred item changes until the complete transition can be reconciled. No test result is reusable as a permission.

## Apple sandbox status and restore

[AppleSandbox.restore](../../services/api/apple_billing.py) accepts an original transaction ID as a lookup key. Supply the authenticated principal, a server clock, a dedicated binding secret and a short-lived App Store server token. Configure distinct products, one subscription group and the approved Apple root in DER format on the server. Never source configuration from a request or a receipt. Use the Apple UUID from the [shared account binding](../../services/api/store_billing.py) for StoreKit's appAccountToken. The Apple and Play values are different even for the same owner.

Each restore reads [Get All Subscription Statuses](https://developer.apple.com/documentation/appstoreserverapi/get-all-subscription-statuses) over the fixed sandbox HTTPS endpoint. The response must identify Vayad, the Sandbox environment, one matching subscription group and one original transaction. Every signed transaction and supplied renewal goes through ES256 verification with an explicit certificate chain, trusted root and the purpose extensions in [Apple's verifier](https://github.com/apple/app-store-server-library-python/blob/main/appstoreserverlibrary/signed_data_verifier.py). The transaction must bind to the signed-in account. Family sharing, upgrades and ambiguous histories cannot grant test access.

An active renewal uses the new signed expiry. Cancellation preserves paid time until the expiry instant. Billing retry, expiry and revocation deny access. Grace requires a matching signed renewal and ends at its provider deadline. All results are in memory only. A failed lookup cannot restore from a cached result. Only local development can issue the read. No store secret, product ID, certificate, checkout or grant is configured in this change.

### Remaining release checks

Codex needs the owner's approved store catalogs, test accounts, Apple trust anchor and restricted sandbox credentials for device and provider tests. Compare actual certificate and payload profiles, verify certificate revocation online before production use, and validate StoreKit and Play checkout and restore across reinstallation and account switching. The sandbox verifier deliberately does no online certificate status checks. Reconcile linked purchases, Play acknowledgement, Apple transaction completion, refunds, ownership conflicts and duplicate or out-of-order provider notifications in a separately reviewed durable service before writing any production entitlement. Keep the existing subscription access checks in place. No production billing or release approval is recorded.

## Verification environments · 30 December 2026

The [production verifier and rollout procedure](store-lifecycle.md) are separate from the sandbox. Use TestFlight and Play license testing for product display, checkout, cancellation, verification, acknowledgment and restore. They cannot issue a live grant. Use a separate approved complimentary account for Premium feature checks. Record the environment for each row below. Only a verified commercial transaction can establish cross-device store access in production. Keep the public release on hold until all applicable evidence is recorded and reviewed.

## Release acceptance record · 29 December 2026

**Hold publication for both stores.** Use a clean purchase account without an owner grant, a second ordinary account for isolation checks and separate store review identities. The 33 Apple and 55 Play tests use synthetic transactions and stand-in responses. No signed device purchase has passed this matrix. Never copy transaction bodies, receipts, account IDs, codes or credentials into this record.

| Test on a signed candidate | Expected result | Apple | Play |
| --- | --- | --- | --- |
| Monthly and annual product fetch | Correct app and catalog, local currency, period, renewal terms and working policy links | Open | Open |
| Purchase with an empty account | Server ties the verified purchase to that account. Premium works on relaunch and the second signed-in device. Finish or acknowledge the purchase exactly once | Open | Open |
| Interrupted, pending or rejected order | No premature grant or duplicate charge. Resume a verified order after a crash | Open | Open |
| Restore after reinstall and account switch | Only the original Vayad account can restore. A spoofed client result or replay cannot transfer access | Open | Open |
| Renewal, grace, retry, hold and expiry | Apply the latest provider state and actual paid-through date. Repeat and reorder notifications, then reconcile missed ones against the store | Open | Open |
| Store cancellation | Open management at the original store. Stop renewal there and keep any remaining paid term. Deleting Vayad never cancels a subscription | Open | Open |
| Refund, revocation and resubscription | Request refunds with the original store. Follow verified access changes, including an immediate revocation. Old events cannot overwrite a new purchase | Open | Open |
| Premium features and downgrade | Test designs, sharing, automation, AI consent, cloud data, archive and account limits. After expiry verify Free restrictions and no loss of saved work | Open | Open |
| Independent review access | Follow [store review access](store-review-access.md) on a clean installation and repeat without developer intervention | Open | Open |

For every row record the commit, build number, device and OS, test environment, UTC time, outcome, defect link and location of redacted evidence. A successful SQL grant, a sandbox parser test or a working cancellation link alone cannot close a purchase row. After provider tests, reconcile the product copy, actual price disclosures, store screenshots and privacy answers against the release binary. Record a separate owner decision before enabling billing or submitting the app.
