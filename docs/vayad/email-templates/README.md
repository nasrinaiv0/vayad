# Sign-in email recovery

Vayad accepts a six-digit code. Supabase Auth can send **Confirm signup** for a new email and **Magic Link** for a returning user. Each has its own HTML body. A broken template can stop a request before the email reaches SMTP. A successful request alone cannot prove delivery.

## Check without sending mail

Run from the repository root with a supported Go toolchain. The default check uses the standard library, a synthetic code and a reserved test URL. It needs no network access or credentials.

```sh
go run tools/signin-email/main.go
(cd tools/signin-email && go test main.go main_test.go)
```

Parsing is insufficient. Go checks the HTML context when it executes the template. A partial tag such as `<div style` can leave it in an attribute name and cause an end-of-context error. The [complete body](sign-in-code.html) renders one `{{ .Token }}` and one link with `{{ .ConfirmationURL }}`. Never paste a rendered example into Auth.

The logo is a public static PNG from Vayad's own domain. Its URL contains no code, address, recipient identifier or tracking parameter. The brand name, instructions, code and button remain text if images are blocked.

## Inspect the hosted templates

Only a project operator with management access can inspect Auth configuration. Keep access tokens in the operator's secure environment. Never use a client key or database service key, print the response, paste credentials into chat or save exported settings here.

1. In the Vayad Supabase dashboard, open **Authentication → Email Templates**. Back up the current bodies of **Magic Link** and **Confirm signup** privately. Check the email code length is six.
2. For a read-only comparison, run `go run tools/signin-email/main.go -remote` with `SUPABASE_ACCESS_TOKEN` already set in the operator environment. This reads the fixed Vayad project via the [Supabase Management API](https://supabase.com/docs/guides/auth/auth-email-templates). It reports a separate result for each body. A missing or custom template, unexpected code length or failed read requires manual review.
3. Before editing, obtain explicit approval for the affected templates. Pause concurrent edits. In the dashboard replace only the broken **body** with the entire contents of [sign-in-code.html](sign-in-code.html), from the doctype through the closing HTML tag. Save and reopen it. Leave subjects, senders, redirects, provider settings and rate limits unchanged.
4. As an alternative to the dashboard edit, after approval and backup run `go run tools/signin-email/main.go -remote -apply`. It only replaces bodies with Go's `ErrEndContext` error, refuses unsupported configurations and checks both bodies and code length after writing. On a failed write or readback, inspect the current settings before retrying. If necessary restore the last known working body from the private backup and verify again. Do not reinstate broken HTML.

A Git merge, app update or Vercel deployment does not install these templates. The commands never send mail. After separate authorization to send, test the affected flows with controlled, deliverable inboxes on a device. Confirm receipt, code entry, session establishment and sign-out. Use a fresh request for the web link because each request can be redeemed only once. Keep codes, addresses, links and tokens out of evidence. If rendering passes and no message arrives, check provider status, rate limits, SMTP and delivery logs before changing anything else.
