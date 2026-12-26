# Let people send from their own accounts

**For:** the owner. **Status (26 December 2026):** nothing here is switched on. Never paste a secret into a chat, an issue or a commit:
it goes only into Google, Microsoft, Supabase or Vercel.

| Way to send | What you do | What each person does |
| --- | --- | --- |
| WhatsApp, Viber, Telegram, LINE, SMS or their email app, one tap | Nothing | Taps Send, then presses send in that app |
| Messenger, Instagram, one tap | Nothing | Taps Send, pastes the copied text |
| Email from Yahoo, iCloud or another mailbox | Part 3 | Connects it with an app password |
| Email from Gmail or Outlook | Parts 1, 2 and 3 | Signs in to Google or Microsoft once |
| Automatic Telegram, SMS, WhatsApp, LINE | Approve each one after its test | Connects a business account of their own |
| Automatic Messenger, Instagram, Viber | Not possible, or only with a paid contract. See [message channels](message-channels.md) | |

## 1. Google

1. At console.cloud.google.com choose the project that "Continue with Google" uses. Search **Gmail API** and enable it.
2. **Google Auth Platform › Branding:** app name Vayad, your support email, `https://vayad.nasrinai.com/privacy` and `https://vayad.nasrinai.com/terms`.
3. **Data Access:** add `https://www.googleapis.com/auth/gmail.send`. Vayad asks for nothing else.
4. **Clients › Create client › Web application**, with this redirect address: `https://vayad.nasrinai.com/api/v1/mail/oauth/gmail/callback`
5. **Audience:** add your own Gmail as a test user. After our test, submit the app for verification. Until Google approves it, only test users
   can connect.

## 2. Microsoft

1. At entra.microsoft.com: **App registrations › New registration**, for *any organizational directory and personal Microsoft accounts*.
2. Redirect address, type **Web**: `https://vayad.nasrinai.com/api/v1/mail/oauth/outlook/callback`
3. **API permissions › Microsoft Graph › Delegated:** `Mail.Send`, `offline_access`, `openid`, `email`.
4. **Certificates & secrets › New client secret.** Write down the day it ends, and make a new one before that day.

## 3. Vercel and the database

1. Vayad project › **Settings › Environment Variables › Production**: `VAYAD_GMAIL_CLIENT_ID`, `VAYAD_GMAIL_CLIENT_SECRET`,
   `VAYAD_OUTLOOK_CLIENT_ID`, `VAYAD_OUTLOOK_CLIENT_SECRET`.
2. With your approval, the developer adds the login `vayad_mailbox_login` (only the role `vayad_mailbox_api`), the encryption keys, and the other
   variables in the [runbook](production-runbook.md).
3. Then a test with your own mailbox: connect, send one estimate to yourself, disconnect, and sign in with Google again.

## Before it is switched on for everyone

- The database has `20261225123000_daily_email_limit.sql`. The numbers in it are yours to change: 50 emails to 20 different people from Vayad's
  address, and 200 from the person's own mailboxes, in 24 hours.
- Invoices from Vayad's own address use another Resend domain and key than the sign-in codes, so a complaint about an invoice can't stop sign-in.
- Google has approved the app, if people outside your test list may connect Gmail.
- For automatic follow-ups only: a rate limit in Vercel's firewall for `/api/v1/pay-date/*`, 30 requests a minute for each address, and Google's
  approval of `gmail.readonly`, which needs a security assessment every year.
