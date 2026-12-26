# Email connections: go-live checklist

**For:** the owner, with Codex for the database steps. **Status (13 December 2026):** built and tested on
branch `claude/email-connections-production`. In production, Gmail and Outlook show **Not set up yet** until
the steps below are done. Connecting an account never sends mail. Sending stays off in code
(`LIVE_PROVIDERS_VERIFIED = False` in `services/api/mail.py`) until a separate, explicit approval.

This page is about a **business workspace's** mailbox. For a person's own mailbox and for WhatsApp, Messenger and the
other apps, see [own accounts](own-accounts-setup.md).

Never paste a client secret, key or database password into a chat, an issue or a commit. Enter them only
in Google Cloud, Microsoft Entra, Supabase and Vercel.

## What users will see

- **Settings › Connected Accounts:** Gmail and Outlook rows that open each provider's page: connected
  accounts, **Connect another account**, permissions and settings. **Connect** opens a pop-up that explains
  the permission (send only, never reads the inbox, disconnect anytime), then hands over to Google or
  Microsoft. Tapping an account opens its details with **Reconnect** and **Disconnect**.
- **Automation:** a workspace owner or admin sees *Connect an email account to send reminders* until a
  mailbox is ready.
- Email connects to a **business workspace**. Only its owners and admins can connect or disconnect.

## 1. Google (Gmail)

1. In Google Cloud Console, create or choose a project for Vayad. Configure the **OAuth consent screen**
   (app name *Vayad*, support email, privacy policy and terms URLs, authorized domain `nasrinai.com`).
2. Add scopes: `openid`, `email` and `https://www.googleapis.com/auth/gmail.send`. Vayad asks for nothing
   else.
3. Create **Credentials › OAuth client ID › Web application** with this authorized redirect URI, exactly:
   `https://vayad.nasrinai.com/api/v1/mail/oauth/gmail/callback`
4. Keep the app in **Testing** and add your own Google accounts as test users. `gmail.send` is a sensitive
   scope: before other people can connect, Google's app verification must be completed. Check Google's
   current requirements when you submit.
5. Keep the **client ID** and **client secret** for step 4 below.

## 2. Microsoft (Outlook)

1. In Microsoft Entra admin center › App registrations › **New registration**. Supported account types:
   *Accounts in any organizational directory and personal Microsoft accounts*.
2. Redirect URI (platform **Web**), exactly:
   `https://vayad.nasrinai.com/api/v1/mail/oauth/outlook/callback`
3. **API permissions › Microsoft Graph › Delegated:** `Mail.Send`, `offline_access`, `openid`, `email`.
4. **Certificates & secrets › New client secret.** Note its expiry date; rotate it before then.
5. Publisher verification is recommended so users see a verified publisher.
6. Keep the **Application (client) ID** and the **secret value**.

## 3. Database (Codex, with your approval)

Production database changes need your explicit authorization. Codex applies, in order, to the Vayad
Supabase project only:

1. Pending prerequisites the mail proposals rely on: `vayad_private.require_draft_session` comes from
   `supabase/migrations/20261214043845_cx13_complete_draft_storage.sql` (with the preceding tracked currency migration), applied
   in the CI rehearsal order in `.github/workflows/invoice-foundation.yml`.
2. `supabase/proposals/mail-oauth-state.sql`, then `supabase/proposals/mail-credential-vault.sql`, then
   `supabase/proposals/mail-connections.sql`.
3. Create a dedicated login `vayad_mail_oauth_login` (no superuser, no bypass RLS) that is a member of
   `vayad_mail_oauth` only. It must **not** be a member of `vayad_mail_delivery`. The API refuses any
   other login.
4. Run `supabase/tests/mail-connections.sql` on a disposable copy first; CI already runs it, plus the
   end-to-end check `tools/verify_mail_connections.py` with a sandbox provider.

## 4. Vercel environment variables (Production)

Generate the two keys on your own computer, one per command, and paste each result straight into Vercel:

```sh
python3 -c "import base64,secrets;print(base64.urlsafe_b64encode(secrets.token_bytes(32)).decode().rstrip('='))"
```

| Variable | Value |
| --- | --- |
| `VAYAD_PUBLIC_ORIGIN` | `https://vayad.nasrinai.com` |
| `VAYAD_MAIL_DATABASE_URL` | `postgresql://vayad_mail_oauth_login:<password>@<db host>:5432/postgres` |
| `VAYAD_MAIL_STATE_KEY` | first generated key |
| `VAYAD_MAIL_CREDENTIAL_KEYS` | `1:<second generated key>` |
| `VAYAD_MAIL_CREDENTIAL_ACTIVE_KEY` | `1` |
| `VAYAD_GMAIL_CLIENT_ID` / `VAYAD_GMAIL_CLIENT_SECRET` | from step 1 |
| `VAYAD_OUTLOOK_CLIENT_ID` / `VAYAD_OUTLOOK_CLIENT_SECRET` | from step 2 |

A provider appears as connectable only when the shared values and that provider's ID and secret are all
valid. To rotate the credential key later, add `2:<new key>`, set the active key to `2`, and keep `1`
until every mailbox has reconnected.

## 5. Deploy and check

1. Redeploy production (env changes apply only to new deployments).
2. `GET https://vayad.nasrinai.com/api/v1/capabilities` → `"mail_connections_configured": true`.
3. Sign in, open Settings › Connected Accounts, connect your own Gmail test account, confirm it shows
   *Ready*, then disconnect it and confirm it disappears. Repeat for Outlook.
4. Also remove Vayad from the account's connected apps on Google or Microsoft after the test.

## 6. Not included here (separate approvals)

- **Live sending.** Requires Codex's security review of this branch (queue item CX25), provider
  verification, a test send from an authorized account, and your written go-ahead. Until then every
  send returns "disabled until provider review".
- **Withdrawing access at the provider.** A person's own Gmail mailbox is withdrawn at Google when they
  disconnect it, and when their account is deleted. It is not withdrawn when they only connect it again, or
  when another account or a business still uses the same mailbox, because Google ends the access for all of
  them. Before you turn mailboxes on, test one thing with a real account: disconnect Gmail, then sign in to
  Vayad with Google. Google may ask for permission once more, because both use the same Google project.
  Microsoft has no such request, so Vayad shows the person where to remove it. A **business workspace's**
  connection still only deletes Vayad's copy (CX26).
