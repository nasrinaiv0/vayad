# Vayad App Review handoff

**29 December 2026 · Codex · Do not submit this test candidate.** The owner provided an Apple rejection for a different app whose localized descriptions omitted the standard app license. Vayad had the same omission in its source. A TestFlight upload does not copy these fields to the App Store. The local checkout contains one English description. App Store Connect may contain more languages.

## Fix the product page in every language

1. Open Vayad in App Store Connect. Check the bundle ID `com.nasrinai.vayad`, iOS version, build, primary language and territories. The project uses the [standard Apple license](https://developer.apple.com/help/app-store-connect/manage-app-information/provide-a-custom-license-agreement/). Verify this in App Information. If a custom license is already selected, reconcile the agreements with the owner before proceeding.
2. For each localization of the iOS version, open **Description**, add the following block with localized labels and unchanged plain URLs, and save. Keep the license in the product description even if it appears inside the app. Promotional text, review notes and the Vayad service agreement serve different purposes.

```text
Terms of Use (EULA)
https://www.apple.com/legal/internet-services/itunes/dev/stdeula/

Privacy Policy
https://vayad.nasrinai.com/privacy

Vayad Terms of Service
https://vayad.nasrinai.com/terms
```

3. Set **Privacy Policy URL** under App Privacy to `https://vayad.nasrinai.com/privacy` and the **Support URL** on the version to `https://vayad.nasrinai.com/support` for each locale. Reopen the saved descriptions. On a fresh device, follow each link before login. In Plans, verify the license, service terms and privacy policy with VoiceOver and larger text. Open the policies offline from Settings.
4. Run `python3 tools/store_check.py` and `python3 -m tools.apple_review --public`. These inspect the [local description](../../store/listing/app-store/description.txt), additional files in `store/listing/app-store/<locale>/description.txt` and the public web pages. A redirect, a login page instead of a document, or a broken link needs investigation.
5. In a trusted checkout with the [App Store Connect variables](app-builds.md) already supplied privately, run `python3 -m tools.apple_review --version 0.1.0` with the **actual** version number. This uses only GET requests to inspect the saved [version descriptions](https://developer.apple.com/documentation/appstoreconnectapi/get-v1-appstoreversions-_id_-appstoreversionlocalizations) and [app information](https://developer.apple.com/documentation/appstoreconnectapi/get-v1-appinfos-_id_-appinfolocalizations). If two records exist, identify the one for submission and pass its ID with `--info-id`. No command writes to Apple. Retain the locale list and check each translation for accuracy. Never put a private key or reviewer credentials in a command, chat, repository or build log.

## Verify the paid submission

| Check | Required evidence |
| --- | --- |
| [2.1 and 2.3](https://developer.apple.com/app-store/review/guidelines/#performance) · completeness and accurate metadata | Working backend, clean install and upgrade, signing and export compliance. All advertised paths work. Supply independent [review access](store-review-access.md) in private fields. Explain why the authenticated invoice service and account-bound plans require sign-in. Identify every purchase and any unusual setup in Review Notes. Use the actual age-rating questionnaire and current [screenshot sizes](https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications/). |
| [3.1.1 and 3.1.2](https://developer.apple.com/app-store/subscriptions/) · subscriptions | Active agreements, tax and banking. Localized monthly and annual subscriptions in one group, duration and total localized price, continuing benefits, renewal and cancellation terms, legal links and Restore Purchases before buying. Provide review screenshots for each purchase. Submit first subscriptions with the matching app version. Show the final paid features in the listing only when verified. Mark purchases clearly. Never ship a test-only checkout or a dormant reviewer switch as the public paid offering. |
| Store lifecycle | Verify on TestFlight, including interrupted purchase and account changes, entitlement delivery, renewals, billing retry, plan changes, refunds, revocations, expiry and restoration across devices. Run on an account without a complimentary grant. Apple handles Apple subscription management and refunds. An invoice QR code is for the customer's business, never a way to buy Vayad. See [checkout](store-test-builds.md). |
| [4.8](https://developer.apple.com/app-store/review/guidelines/#login-services) · access | Apple, Google and email code sign-in, private relay and returning users, MFA, cancellation, app lock, different login after logout and reinstall. No reusable customer password or hidden entry. Make sure a reviewer can return independently. |
| [5.1.1](https://developer.apple.com/help/app-review/guideline-reference/5-1-1-account-deletion) · deletion | In-app initiation, 30-day recovery with a precise deadline, paused access, completed deletion and confirmation, Apple token revocation, failure and retry evidence. Verify immediate deletion handling where required by law. Explain separately that app deletion does not cancel an Apple subscription. Only activate after the service and keys work. |
| [5.1.1 and 5.1.2](https://developer.apple.com/app-store/review/guidelines/#privacy) · privacy | Compare privacy labels with actual data flows, third-party protection agreements, retention and store purchase data. Verify clear opt-in before sharing with AI providers from all entry points, revocation and reporting. Check the archive's privacy report, required reasons, SDK signatures, tracking disclosures and permission prompts. |
| Final binary | Check [current SDK deadlines](https://developer.apple.com/support/upcoming-requirements/), App Store Connect processing and warnings. Test iPhone, iPad and supported screen sizes in portrait, landscape, split view where supported, light and dark, offline, large text and VoiceOver. Match every result to the signed build, revision and date. |

## Exercise account changes on the review build

Open **Your account → Add another account**. Use Back on the sign-in and code screens. Check that the original invoice and account remain available. Check an interrupted provider return, MFA, a rejected code and a confirmed switch separately. Free keeps one account on this device. Premium allows up to three account associations. Confirm the warning before clearing local-only work.

On an Apple-linked account, start deletion and cancel the Apple sheet. Confirm that deletion can still be scheduled without disconnect approval. On a different test identity, authorize Apple and cancel the deletion itself. No revocation request should be sent. Then verify a confirmed schedule, immediate local sign-out, restricted re-entry, retry after an expired authorization, reactivation within 30 days and removal at the deadline. Check server-side Apple revocation and its audit evidence. Restore any test purchase separately. Apple handles cancellation and refunds.

## Evidence and remaining work

On 29 December, all five anonymous HTTPS pages returned 200 with the expected document titles, including the [account deletion page](https://vayad.nasrinai.com/delete-account). Tests cover a missing license in a secondary locale, malformed URLs, unrelated product descriptions, missing privacy or support fields, ambiguous records and partial results. Saved Apple fields and signed purchase flows still need verification. See the [publishing checklist](publishing-checklist.md) for remaining release gates. No automated check predicts Apple's decision.
