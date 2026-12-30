# Store pictures and texts

Everything App Store Connect and Google Play ask for when Vayad is listed: pictures, texts, [privacy answers](#privacy-answers) and [review rules](#review-rules). Nothing here is uploaded by itself.

## Where each file goes

**App Store Connect**, on the page of the app version:

| File | Field |
| --- | --- |
| `app-store/iphone/6.9-inch/` | Screenshots, iPhone, large size (1320 × 2868) |
| `app-store/iphone/6.3-inch/` | Screenshots, iPhone, medium size (1206 × 2622) |
| `app-store/ipad/` | Screenshots, iPad 13-inch (2064 × 2752) |
| `app-store/header.png` | Header and Search Results, header (3840 × 1646) |
| `app-store/search.png` | Header and Search Results, search picture (3840 × 2560) |
| `listing/app-store/*.txt` | The field with the same name. `whats-new.txt` is *What's New in This Version*, which Apple asks for from the second version on |

**Before review**, use the [Apple submission checklist](../docs/vayad/apple-review.md). Each localized Description must contain the full [Apple Terms of Use (EULA)](https://www.apple.com/legal/internet-services/itunes/dev/stdeula/) URL alongside Privacy Policy and Vayad Terms of Service. Review Notes alone cannot put that link on the product page. Verify saved fields with the read-only check in the checklist.

The App Store icon comes from the uploaded build.

**Google Play Console**, under the main store listing:

| File | Field |
| --- | --- |
| `google-play/icon.png` | App icon (512 × 512) |
| `google-play/feature.png` | Feature graphic (1024 × 500) |
| `google-play/phone/` | Phone screenshots (1440 × 2560) |
| `google-play/tablet/` | 7-inch and 10-inch tablet screenshots (2560 × 1440), the same files for both |
| `listing/google-play/*.txt` | The field with the same name. `whats-new.txt` goes in *Release notes*, on the page of the release |

Upload the numbered pictures in order. One invoice folds itself into Vayad's plane from the first to the last.

## Before you send the listing for review

**Hold the complete release until paid features and billing are verified.** The current gallery and default listing cover Free features only. A separate [Premium submission package](paid-review/README.md) contains proposed English descriptions, product names and benefits. Compare all copy, disclosures and screenshots with the final signed build before submission.

- **The listing describes what every account gets.** Premium can't be bought in the app yet, so the texts and the pictures leave it out (owner decision, 27 December 2026). Every picture is a page of an account without a subscription, and all of them show the same invoice, INV-0104 for ₱10,000.00. `tests/test_store.py` checks the panels in `art/screens.ts` against the captures. Bring Premium back into both when in-app purchases exist.
- **No picture shows reminders or sending.** Never write that Vayad sends an invoice or a reminder by itself.
- **The iPhone and iPad review screen has a small *Compare plans* link** under *Download PDF* (picture 2). It is the real page of the live version. Decide with the owner whether it stays in the first release, then photograph that page again.
- Follow the [dedicated review account procedure](../docs/vayad/store-review-access.md). Keep normal sign-in. Verify independent repeat access with each store.
- **Leave *Custom License Agreement* empty in App Store Connect.** Apple's standard agreement then applies to the App Store app, next to our own terms for the service. A custom one has to carry clauses that Apple sets.
- **The texts say what is true today.** Vayad makes invoices and doesn't register them with a tax authority. Email from Vayad's own address, automatic follow-ups and payment collection are off, so the texts leave them out. Change the texts when that changes. `store_check.py` refuses "draft", "estimate" and "quote", because Vayad makes neither.
- `listing/google-play/whats-new.txt` is the note for the first release in Google Play. `listing/app-store/whats-new.txt` describes the update of 26 December 2026 and waits for the second version, because Apple has no such field for the first one. Write a new one for every release, at most 500 letters for Google.
- **The texts name only what an account without a subscription can do.** It downloads the PDF, and the person sends it. Sharing from the app, QR codes and more designs come with a subscription, so the subtitle, the keywords and the descriptions leave them out. The web and Android apps print a logo only with a subscription, so the Google Play texts speak of the business name. `tests/test_store.py` checks these words.
- Google's own page for the feature graphic and screenshots could not be read from here. Those sizes come from published guides. The Play Console refuses a wrong size when you upload it.
- From April 2027 Apple also asks for iPhone Duo screenshots from apps built with the iOS 27.1 SDK or later. Vayad is one of them.

## Privacy answers

Both stores publish these answers next to the listing, so they have to match the build you upload. They describe the code in this repository. Nobody has inspected a signed build or its network traffic yet. Do that first, with the steps in [native acceptance](../docs/vayad/native-acceptance.md#privacy-review).

### Apple: App Privacy

Apple counts data as collected when it leaves the device and we, or a company we use, can read it for longer than it takes to answer the request ([Apple's definitions](https://developer.apple.com/app-store/app-privacy-details/)). These are the answers for the iPhone and iPad app that saves invoices, clients and business details in the account. An older build saved less. `apps/apple/Vayad/PrivacyInfo.xcprivacy` lists the same types.

- **Do you or your partners collect data?** Yes.
- **Is any of it used for tracking?** No. There is no advertising or analytics code in `apps/apple/project.yml`, and `NSPrivacyTracking` is false.
- **Purchase history** covers the purchase token and plan status sent for server verification and restoration. Review the billing SDK disclosure before enabling checkout.
- **What is every type below used for?** App Functionality for all types. For Coarse Location also select Product Personalization because the optional background adapts to the forecast.

| Data type | Linked to the person | What it is | Where it comes from |
| --- | --- | --- | --- |
| Coarse Location | Yes, conservatively | After opt-in, MET Norway logs an IP address alongside coordinates rounded to 0.1°. No account details are sent to MET Norway. Verify provider retention and linkage before filing | [Local weather](../docs/vayad/apple-weather.md), [MET’s terms](https://api.met.no/doc/TermsOfService) |
| Email Address | Yes | The address used to sign in, the business's own and those of clients. Sign in with Apple asks for the email only. Google gives the account service the email, the name and the picture of the Google Account | `Features/SignInView.swift`, `Core/BusinessProfile.swift`, `Core/Clients.swift` |
| User ID | Yes | The account number that Supabase gives each account | `Core/AccountService.swift` |
| Name | Yes | The names of the person, the business and clients | `Core/AccountProfile.swift`, `Core/BusinessProfile.swift`, `Core/Clients.swift` |
| Phone Number | Yes | The number of the business and of clients | `Core/BusinessProfile.swift`, `Core/Clients.swift` |
| Physical Address | Yes | The address of the business and of clients, when the person types one | `Core/BusinessProfile.swift`, `Core/DraftForm.swift` |
| Other User Contact Info | Yes | A client's Messenger, Instagram and Telegram names, and the business's website | `Core/ClientCard.swift`, `Core/BusinessProfile.swift` |
| Payment Info | Yes | The bank name, account name and number, and what a payment QR code says | `Core/BusinessProfile.swift`, `Core/PaymentMethods.swift` |
| Other Financial Info | Yes | Amounts on invoices and the payments the person records | `Core/DraftCloud.swift`, `Core/ClientPages.swift` |
| Purchase History | Yes | Store transaction identifiers and plan status for verification, restoration and renewal. Live purchases use a separate account binding and server ledger. Test purchases do not grant live access | `Core/AppleStore.swift`, `services/api/store_checkout.py`, `services/api/store_delivery.py` |
| Photos or Videos | Yes | The logo and a page background. A picture of a QR code is read on the device and never sent | `Core/BusinessProfile.swift`, `Core/InvoiceLogo.swift` |
| Other User Content | Yes | Items, notes, terms, reminder wording and messages to Aries AI | `Core/DraftCloud.swift`, `Core/MessagePlans.swift`, `Core/AriesRequest.swift` |
| Customer Support | Yes | Requests for a copy, a correction or deletion, reports of an AI answer, and emails to support | `Features/PrivacyCenter.swift`, `Features/ReportSheet.swift` |
| Other Diagnostic Data | Yes, to be careful | Request number, operation, result and time taken. Our own log line holds no account. The host's log can hold an IP address | `services/api/main.py` |
| Other Data Types | Yes | The business's tax number, when the person types one | `Core/BusinessProfile.swift` |

Answer **No** to the rest. The iPhone app requests approximate location only when someone turns on Local weather. It has no background location access and asks for no contacts, photos library, microphone or advertising identifier. It asks for the camera only to read a payment QR code, and that picture stays on the device. Face ID stays with the system.

Change the answers before you upload a build that does one of these:

| When the iPhone app… | Also declare |
| --- | --- |
| connects a mailbox or sends email | Emails or Text Messages |

### Google: Data safety

The Android app is the web app in a shell, so it saves far more than the iPhone app. Google's page could not be opened from here. The names of the data types come from a search of [its help page](https://support.google.com/googleplay/android-developer/answer/10787469), so compare each one with the form.

- **Does the app collect or share data?** It collects data. We answer **No** for sharing, because Google doesn't count a company that works for us under our instructions, or a transfer the person starts. That answer holds only once the provider agreements are accepted, see [legal readiness](../docs/vayad/legal-readiness.md).
- **Is all data encrypted in transit?** Yes. `AndroidManifest.xml` refuses plain connections.
- **How do people create an account?** With an email code, Apple or Google.
- **Can people ask for deletion?** Yes, in the app and at `https://vayad.nasrinai.com/delete-account`. That page has to accept requests online before you answer, see 5.1.1(v) below.
- **Purchase history** covers the purchase token and plan status sent for server verification and restoration. Review the billing SDK disclosure before enabling checkout.
- **What is every type below used for?** App functionality. Email address and User IDs also serve account management.

| Data type | Required or optional | What it is | Where it is kept |
| --- | --- | --- | --- |
| Email address | Required | Sign-in, and clients' addresses | Supabase sign-in, `202612060002_personal_clients.sql` |
| User IDs | Required | The account number | Every table with an owner |
| Approximate location | Optional | Foreground location for the weather background, rounded on device to 0.1° | MET Norway receives the approximate area and connection IP. Confirm the provider's retention and sharing classification before submission. |
| Name | Optional | Display name, business name | `202612070009_business_profiles.sql` |
| Address, Phone number | Optional | Business and client details | `202612070009_business_profiles.sql`, `202612060002_personal_clients.sql` |
| Other info (personal) | Optional | Tax identification number | `202612070009_business_profiles.sql` |
| User payment info | Optional | Bank name, account name and number, and what a payment QR code says | `202612070009_business_profiles.sql` |
| Purchase history | Optional | Subscription status and dates, an account binding and encrypted Play token for verification, restoration and renewal | `20261230030000_store_subscriptions.sql` |
| Other financial info | Optional | Amounts on invoices, payments the person records | `202612060001_personal_drafts.sql`, `20261223230000_client_profiles.sql` |
| Contacts | Optional | Clients the person types in, with their messaging names. The app never reads the phone's contacts | `202612060002_personal_clients.sql`, `20261225120000_message_reminders.sql` |
| Photos | Optional | A logo and a page background. The picture of a QR code is read on the device and never sent | `202612070009_business_profiles.sql` |
| Other in-app messages | Optional | Chats with Aries. Our servers pass them on and keep no copy, so mark them as processed ephemerally | `services/api/assistant*.py` |
| Emails | Optional | Only while *Email to client*, mailboxes or follow-ups are on. Off today, so leave it out until then | `20261223180000_personal_mailboxes.sql`, `20261223210000_automatic_follow_ups.sql` |
| Other user-generated content | Optional | Item descriptions, notes, terms, reminder wording | `202612060001_personal_drafts.sql`, `20261225120000_message_reminders.sql` |
| Diagnostics | Required | Request number, operation, result and time taken | `services/api/main.py` |

The Android app requests internet and approximate foreground location. The location permission is optional and applies only to the weather background. Declare personalization and app functionality for approximate location. Review MET Norway’s [logging and terms](https://api.met.no/doc/TermsOfService) for sharing and device identifier disclosures. The app does not request background or precise location, contacts, calendar, microphone or health permissions.

## Review rules

What a reviewer is likely to check, and where Vayad stands. **Missing** means don't submit yet.

### App Store ([guidelines](https://developer.apple.com/app-store/review/guidelines/))

| Rule | What it asks | Where Vayad stands |
| --- | --- | --- |
| 1.2 | AI apps filter bad content, let people report it and show how to reach us | Descriptions are checked before a picture is made. Every AI answer and design has *Report* in its menu, on iPhone too, and support is in the app |
| 1.5 | An easy way to contact us, in the app and at the support link | `/support` works without an account or a script. *Support & about* in Settings |
| 2.1(a) | Finished app, working links, demo account | **Blocked**. The owner will provide an ordinary dedicated account with complimentary Premium. Confirm full independent access on the signed build before submission. |
| 2.3.1, 2.3.2 | Show only what the app offers, and say what needs a purchase | The public gallery covers the Free features. Confirm that each signed screenshot still matches the current design. Where Premium is shown, label it as a subscription and verify the localized product sheet. |
| 2.3.6 | Honest age rating | Our terms say 18 and over. Answer the questions about AI and web access from the build |
| 2.3.10 | Name no other mobile platform, in the app and in the texts and pictures of the store | The policies and the help leave those parts out in this app (`PlatformWords`), and the website keeps the full text. `tests/test_apple_base.py` checks it |
| 3.1.1 | Unlock features only with in-app purchase | Commercial checkout defaults to off. Where enabled, use only StoreKit for in-app sales on Apple devices. Tell the reviewer that QR codes on an invoice are how a client pays the business. They unlock nothing in Vayad |
| 3.1.2 | Say what a subscription gives, its price and its length before asking | The signed app and server must agree on the store environment. Check localized monthly and annual prices, renewal, terms, privacy, confirmation, restore, expiry and refund on the authorized build. TestFlight purchases cannot unlock production access. Public sales stay off pending approval. |
| 4.2 | More than a website in a frame | A native SwiftUI app with widgets, Siri and on-device reading |
| 4.8 | Another private way to sign in next to a social login | Sign in with Apple stands first, above "Continue with Google" and the email code |
| 5.1.1(i) | Privacy policy in the app and in App Store Connect. It says what is collected, how long it is kept, and that companies we use protect it equally | Check every saved Privacy Policy URL against `https://vayad.nasrinai.com/privacy`. **Missing**: the equal protection sentence. It can go in once the provider agreements are accepted |
| 5.1.1(v), account | Let people in without a login, unless accounts matter | The Apple app requires sign-in for templates and the workspace. Explain that invoices, totals, PDFs and saved records depend on the authenticated service. Help and policies remain public. |
| 5.1.1(v), deletion | Delete the whole account from inside the app, say how long it takes and confirm it. No email needed | The request, its status and *Reactivate account* are in the app. The page promises 30 days. **Missing**: online requests are closed in the database until the owner agrees to open them, and one deletion has to be rehearsed from start to end ([details](https://developer.apple.com/support/offering-account-deletion-in-your-app/)) |
| 5.1.1(v), Sign in with Apple | Withdraw Apple's permission when the account goes | Built in `services/api/apple_revocation.py`, with its database update. **Missing**: the key at Apple and a rehearsal with it |
| 5.1.2(i) | Name any AI company that gets personal data, and ask first | The policy names OpenRouter. Every app asks before the first message goes to it, and once more before the first design or background. *Automation & AI* in Settings has a switch for each |

### Google Play

These points come from searches of Google's help pages, which could not be opened from here. Read the linked page before you answer.

| Policy | What it asks | Where Vayad stands |
| --- | --- | --- |
| [App access](https://support.google.com/googleplay/android-developer/answer/15748846) | Always available, reusable sign-in from any location | **Blocked** until the dedicated identity can sign in without a one-time code or help from the owner |
| [AI-generated content](https://support.google.com/googleplay/android-developer/answer/13985936) | A way to report a bad result without leaving the app | *Report* is in the menu under every AI answer and design |
| [Account deletion](https://support.google.com/googleplay/android-developer/answer/13327111) | A way in the app, and a web page that names the app and works after uninstalling it | Both exist. **Missing**: open online requests, as above |
| [User data](https://support.google.com/googleplay/android-developer/answer/10144311) | Privacy policy, only the data needed, a clear question before anything unexpected. This covers AI companies too | Policy at `/privacy`. AI answers are off until the person says yes. Mailboxes and follow-ups explain themselves before they start |
| [Payments](https://support.google.com/googleplay/android-developer/answer/9858738) | Digital features are sold through Google Play Billing | Test purchases require an approved license tester, an internal Play install and test payment method. Verify the signed build before any sale. |
| Target API level | A recent Android version | `targetSdkVersion` is 37 in `apps/android/android/variables.gradle`. Check the current minimum in the Play Console |
| Developer details | A name and contact. Google shows a full address once an app earns money | **Missing**: the owner has to choose a business address that isn't a home before turning on payments |

## Make them again

1. **iPhone and iPad screens.** The *Store pictures* workflow photographs the real app in Apple's simulators, signed in to a made-up business (`world.py`). Unpack its two downloads into `build/iPhone` and `build/iPad`.
2. **Android screens.** `npx playwright test --config store/android/playwright.config.ts` photographs the app that the Android build wraps, in Chromium. It isn't an Android device.
3. **Pictures.** `node store/art/build.ts` draws everything. Add part of a file name to draw only that. Captions are in `art/screens.ts`, headers in `art/headers.ts`, the paper folds in `art/fold.ts`.
4. **Check.** `python3 tools/store_check.py` checks sizes, see-through pixels, text lengths and wording. `tests/test_store.py` runs it in every pull request.
5. **Look at every picture yourself.** Then run `python3 tools/store_check.py --looked-at` and commit `looked-at.txt` with the pictures. From then on the check complains again as soon as a caption, the example business or a capture step changes.

The fox and the icon are the original artwork. The names, clients and amounts are made up.
