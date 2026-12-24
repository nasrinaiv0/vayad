# Automatic follow-ups from your own mailbox: design

**Status:** approved by the owner on 23 December 2026, with the changes marked "owner" below.

**Why.** The owner wants people to connect their email in Automation and have Vayad "do the rest", after accepting read and write access with precautions and a disclaimer. Vayad must read only the client's emails, never the whole inbox.

**Goals**
- Connect once in Automation: choose a provider, read one page, accept, sign in.
- Vayad sends the reminders the person approved, from their own address, without asking again.
- Vayad reads the client's emails, not only their replies, and decides from the content whether to pause or continue (owner).
- A client who asks for more time gets a reminder every 7 days (owner).
- A button in each reminder lets the client choose when to pay. Vayad then plans new reminders around that date (owner).

**Not goals.** Answering clients, sorting or deleting mail, chasing people the person has not emailed, taking payments, changing a due date, business-workspace collection (it needs numbered invoices, which are not available yet).

**It has failed if** Vayad opens an email that is not from the client, keeps reminding a client who says they paid or disagrees, sends the same reminder twice, or sends after someone pressed Pause.

## What it follows up

Numbered invoices cannot be issued in Vayad yet. A follow-up belongs to an email the person already sent from their own mailbox with Email to client. The server takes the client, amount and due date from that email.

## What the person sees

1. **Automation**, at the top: "Follow up automatically", with the provider logos.
2. **One page to accept** before the provider's own sign-in. The text is below.
3. **After emailing a client:** "Follow up" with three reminders: 3 days before the due date, on the due date and 7 days after. Each can be turned off. All wording can be read and changed first, including the two messages used when a client asks for more time or chooses a date.
4. **Automation lists each follow-up:** client, next date, what happened, last check, Pause. One switch pauses everything.

## What Vayad decides

Just before a reminder, Vayad reads the client's new emails since the last check.

| What the client's email says | What happens |
| --- | --- |
| Nothing new, or an email about something else, or an automatic reply | The reminder is sent |
| Asks for more time ("can I pay next week?") | A reminder every 7 days from now, at most 4, then it stops and the person is told |
| Says it is paid | Paused. The person is told |
| Asks a question, disagrees, or asks to stop | Paused. The person is told |
| About this invoice, but not clear | Paused. The person is told |

Two signs together, such as "I need more time, and the amount is wrong", pause. The person can continue from Automation.

Fixed word lists on Vayad's server decide this, in English and Filipino. No AI reads the email. Other languages end as "not clear", so they pause. A forged or tricky email can only pause a follow-up or slow it to every 7 days.

## The button for clients

Each reminder has **Choose when to pay**. It opens a Vayad page that needs no account. The page shows the business, the amount and the due date, and offers 7, 14 or 30 days or another date, up to 60 days ahead. Opening it changes nothing; the client has to confirm.

After a choice, Vayad drops the planned reminders, sends one on the chosen date and one 7 days later, and shows the date to the person. The client can change it, three times in total. The page takes no payment and says that the due date itself has not changed.

The link has a secret that only works for one follow-up. The database keeps a fingerprint of it, not the link.

## Reading only the client

No provider offers a permission limited to certain people. The permission covers the mailbox, so the limit is in Vayad.

| Provider | Permission | What Vayad asks the provider for |
| --- | --- | --- |
| Gmail | `gmail.readonly` with `gmail.send` | Emails from the client's address since the last check. It confirms the sender before opening one |
| Outlook | `Mail.Read` with `Mail.Send` | The same, filtered by sender |
| Yahoo, iCloud, others | The app password | The same search, in the inbox only, opened read-only |

Rules:

1. Vayad looks only when a reminder is due.
2. One file does all reading. It needs a client address and a date, and cannot list an inbox. Tests fail if it asks a provider for anything else.
3. The text is read in memory, turned into one of the outcomes above, and dropped. Vayad stores the outcome and the time, never the subject or text.
4. If the check fails, the reminder is not sent. Vayad tries again later and shows the problem.
5. Nothing read goes to the AI, to advertising or to a person at Vayad.

## The page to accept

> **Let Vayad follow up for you**
>
> **Vayad will**
> - Send the reminders you turn on, from your address
> - Read that client's emails just before each reminder
> - Pause if they say they paid, ask a question or disagree
> - Remind them every 7 days if they ask for more time
>
> **Vayad won't**
> - Look at emails from anyone else
> - Keep what an email says, or give it to an AI
> - Change or delete your mail
>
> **Before you agree**
> - Google will describe this as access to read your mailbox. It has no "clients only" choice, so Vayad sets that limit itself.
> - Reminders go out without asking you again. Check the client, amount and dates first.
> - Vayad can misread an email, and can't see payments. Turn a follow-up off when you're paid.
> - Emails from a different address are missed.
> - You're responsible for what is sent in your name.
>
> ☐ I understand. Vayad may read this client mail and send reminders for me.
>
> **Continue to Google**

The provider's name changes with the choice. For an app password, the first point says that the password can open the whole mailbox. The version accepted and the time are recorded. A changed page has to be accepted again. The box starts empty.

## Approaches

| | Trade-off |
| --- | --- |
| Check headers just before sending (first proposal) | Reads the least, but cannot tell "I paid" from "please wait". The owner chose to read content |
| **Read the client's emails just before sending, decide with fixed rules** (chosen) | Understands the common cases. Nothing leaves Vayad's server. Pauses when unsure |
| The same, decided by an AI | Understands more languages. Sends clients' private emails to another company, costs money for each check, and can be tricked by the email's own text |
| Watch the inbox all the time | Fastest. Works against the owner's limit |

## How it runs

- A scheduled job runs every 15 minutes and handles several follow-ups at a time.
- It uses a new database login that can open only a mailbox with a current acceptance and a due follow-up.
- Each reminder is claimed before it is sent, so two runs cannot send it twice. An unknown result is never retried on its own.
- Reminders go out between 09:00 and 17:00 in the person's time zone, at most one a day to a client. After a missed day, only the latest one is sent.
- Pause, disconnect, a lapsed plan or a deleted account stops the next send.
- A master switch turns all automatic sending off. It starts off. Gmail reading has a second switch, also off.
- Follow-ups are deleted 90 days after they end, and with the account.

## Before each provider can go live

- **Gmail:** Google's verification and a yearly security assessment. The clients-only limit does not remove this. Test accounts can try it first.
- **Outlook:** a Microsoft app registration.
- **Yahoo, iCloud, others:** the hosting must allow mail connections. Not tested yet.
- The page to accept, the client's page, the terms and the privacy policy need a lawyer's review.

## Calls made while designing (not the owner's)

- Fixed rules instead of an AI, in English and Filipino.
- At most 4 weekly reminders after a request for more time.
- Up to 60 days ahead and three choices on the client's page. Two reminders after a choice.
- Reminders are short messages without the PDF, because the first email has it.
- Results appear in Automation. Vayad does not email the person about them yet.
- Follow up on emailed estimates until numbered invoices exist.
- Existing send-only mailboxes stay send-only until their owner accepts this page and connects again.
- Premium only, like sending from a mailbox.
