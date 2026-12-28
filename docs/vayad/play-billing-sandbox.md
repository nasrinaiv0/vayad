# Google Play billing sandbox

Before implementation, Codex on 6814b31. BILL1 is missing provider verification. Implement the server-side Google Play test-purchase read path only. Reuse the bounded HTTPS transport, one fixed Vayad debug package, owner-supplied product and base-plan configuration, and a server-derived opaque account binding. Exercise lifecycle and untrusted data with synthetic responses. No new endpoint, database grant, client trust, Google call, paid execution or customer communication. No sandbox receipt may ever populate the live subscription table. Apple transactions, production Play, acknowledgment, store-side refunds and verified account reconciliation remain separately gated.

Official references checked on 19 December 2026 include [subscriptionsv2.get](https://developers.google.com/android-publisher/api-ref/rest/v3/purchases.subscriptionsv2/get), [SubscriptionPurchaseV2](https://developers.google.com/android-publisher/api-ref/rest/v3/purchases.subscriptionsv2), [lifecycle](https://developer.android.com/google/play/billing/lifecycle/subscriptions), [billing security](https://developer.android.com/google/play/billing/security) and [testing](https://developer.android.com/google/play/billing/test). Google uses the same API for test purchases. Only a testPurchase marker in an authenticated Publisher response identifies sandbox evidence.

## Acceptance before commit

Verified in isolation for synthetic reads only. The new 41 cases passed as part of the locked API suite. The server rejects mixed or linked purchases, unknown states, redirects, oversized and ambiguous responses, partial catalog matches and non-test purchases. Provider errors expose no identifiers. A test decision is in memory only. Use a server-generated account binding and a trusted clock. Test access requires verified evidence including an acknowledged order. Cancellation preserves test eligibility to the paid-through date, subject to the latest provider observation. Grace is limited to the provider expiry. No pending, paused, held or expired state has test access.

Production disabled. Obtain an owner-approved test package registration matching the debug application ID, monthly and annual catalog, restricted Publisher access, test accounts and a verified client-to-server account binding before a real sandbox test. No price, free trial, registration or access token was provisioned. Do not route a client response through this interface or persist its result as a real account entitlement. Review production verification, replay and cross-account protection, acknowledgment, notification ordering, refund/revoke and linked-token handling separately.

## Development boundary

Only an explicitly local process with VERCEL_ENV set to development, no hosted VERCEL marker and no conflicting target environment can make this call. Both the assessment and transport check the boundary. Tests use a mock connection factory. No credentials are needed. Fractions smaller than a microsecond advance to the first representable clock tick on or after that boundary. This keeps the start inclusive and the end exclusive.

## Restore a test purchase

Use a freshly authenticated principal and a dedicated random server key of at least 32 bytes with `sandbox_account`. Only the corresponding opaque store value goes to the purchasing client. Keep this key stable across sessions. Rotation without a migration will invalidate previous bindings. `PlaySandbox.restore` derives the expected account again and reads Publisher on every attempt. A token identifies what to look up. It cannot establish ownership. Reject replacement and deferred item changes until the complete transition can be reconciled. No test result is reusable as a permission.
