# Store pictures and texts

Everything App Store Connect and Google Play ask for when Vayad is listed. Nothing here is uploaded by itself.

## Where each file goes

**App Store Connect**, on the page of the app version:

| File | Field |
| --- | --- |
| `app-store/iphone/6.9-inch/` | Screenshots, iPhone, large size (1320 × 2868) |
| `app-store/iphone/6.3-inch/` | Screenshots, iPhone, medium size (1206 × 2622) |
| `app-store/ipad/` | Screenshots, iPad 13-inch (2064 × 2752) |
| `app-store/header.png` | Header and Search Results, header (3840 × 1646) |
| `app-store/search.png` | Header and Search Results, search picture (3840 × 2560) |
| `listing/app-store/*.txt` | The field with the same name |

The App Store icon comes from the uploaded build.

**Google Play Console**, under the main store listing:

| File | Field |
| --- | --- |
| `google-play/icon.png` | App icon (512 × 512) |
| `google-play/feature.png` | Feature graphic (1024 × 500) |
| `google-play/phone/` | Phone screenshots (1440 × 2560) |
| `google-play/tablet/` | 7-inch and 10-inch tablet screenshots (2560 × 1440), the same files for both |
| `listing/google-play/*.txt` | The field with the same name |

Upload the numbered pictures in order. One invoice folds itself into Vayad's plane from the first to the last.

## Before you send the listing for review

- **Picture 4 shows the reminder plan.** It is a preview. Vayad doesn't send reminders yet, and both the caption and the screen say so. Keep that wording until reminders are live.
- **Premium can't be bought in the app yet.** Most pictures show Premium features and say so. Add in-app purchases first, or a reviewer can reject the app for showing something nobody can buy.
- Give the reviewer a test account with Premium.
- The texts leave out email sending, payment collection and official receipts because those are off. Change the texts when that changes.
- Google's own page for the feature graphic and screenshots could not be read from here. Those sizes come from published guides. The Play Console refuses a wrong size when you upload it.
- From April 2027 Apple also asks for iPhone Duo screenshots from apps built with the iOS 27.1 SDK or later. Vayad is one of them.

## Make them again

1. **iPhone and iPad screens.** The *Store pictures* workflow photographs the real app in Apple's simulators, signed in to a made-up business (`world.py`). Unpack its two downloads into `build/iPhone` and `build/iPad`.
2. **Android screens.** `npx playwright test --config store/android/playwright.config.ts` photographs the app that the Android build wraps, in Chromium. It isn't an Android device.
3. **Pictures.** `node store/art/build.ts` draws everything. Add part of a file name to draw only that. Captions are in `art/screens.ts`, headers in `art/headers.ts`, the paper folds in `art/fold.ts`.
4. **Check.** `python3 tools/store_check.py` checks sizes, see-through pixels, text lengths and wording. `tests/test_store.py` runs it in every pull request.

The fox and the icon are the original artwork. The names, clients and amounts are made up.
