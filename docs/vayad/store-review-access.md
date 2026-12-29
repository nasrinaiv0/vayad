# Vayad store review access

**Release on hold · 29 December 2026**

The owner will create a dedicated, ordinary Vayad account and grant complimentary Premium from the MFA-protected owner console. Everyone signs in. Keep guest entry, fixed codes, app passwords, hidden reviewer unlocks and hardcoded identities out of the app. No reviewer account has been provisioned by this work.

## Before entering review details

- [Apple](https://developer.apple.com/app-store/review/guidelines/#app-completeness) needs an active account with full functionality, a working backend and instructions. Make sure a reviewer can sign in independently on a new device throughout review.
- [Google Play](https://support.google.com/googleplay/android-developer/answer/15748846) requires reusable sign-in details in English that work anywhere at any time. An email address plus a one-time code or a request to contact the developer fails that requirement. Test a dedicated identity with an existing supported provider on clean devices. A provider that requires a new-device approval or additional one-time code still blocks review. Resolve this with Play before submitting if repeatable access is unavailable.
- Give each store only its own dedicated account details through the private review fields. Never share the owner account, MFA secret, personal inbox or customer data. Keep real credentials out of source, screenshots, issue trackers and logs. Keep the review accounts active through review and future rechecks.
- Independently verify checkout, purchase restoration, renewal, expiration and revocation with real store test accounts. A complimentary grant can mask a billing failure. Use a separate account without a grant for purchases.

## Owner procedure

1. After approved deployment and owner provisioning, create the dedicated ordinary account through normal sign-in. Use fictional invoice and client details. Verify the exact email the provider registered, including any Apple relay address. Keep this account outside the owner list.
2. Separately sign in as the developer at [the owner console](https://vayad.nasrinai.com/owner). Complete the authenticator challenge. The production route returned 404 during the pre-release check. See [owner setup](developer-console.md).
3. Open **Accounts**, search for the exact email and inspect the selected account and dates. Stop if it has the Owner badge, a store subscription or an unexpected identity. Choose **Add a month** or **Add a year**, then **Add access**. Reopen the row and verify the date and **History**. Repeating a successful grant extends the term.
4. Sign in separately as the reviewer on a clean device. Confirm Premium designs, PDF download, sharing, automation and cloud access for the final supported build. Verify the account cannot open the console. Log out, reopen, test Back, and repeat sign-in without owner involvement. Record the build, OS, date and result without identifying details.
5. Verify complimentary revocation on a separate rehearsal account via **End access**. Confirm the next plan check returns Free and saved work remains protected. Maintain the submitted account for the required review period and monitor expiry. Apple and Google handle store cancellations and refunds.

## Private reviewer instructions to complete after verification

Open Vayad and choose **Sign in**. Use the verified provider and dedicated identity supplied in the store's private access fields. The account has complimentary Premium. Open Templates, choose a design, then create an invoice with fictional details. Review the total and download the PDF. Open Automation to inspect scheduling. Use only authorized test destinations. Do not send a real invoice, contact a customer or initiate a real payment.

Before submission replace the generic provider instructions with the exact working sign-in steps. Document any feature requiring separate setup, the supported test environment and the billing test path. Check the final build against the [publishing checklist](publishing-checklist.md).
