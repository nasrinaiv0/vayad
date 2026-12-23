# Automatic follow-ups from your own mailbox: design

**Status:** waiting for the owner's approval. Nothing is built.

**Why.** The owner wants people to connect their email in Automation and have Vayad "do the rest", after accepting read and write access with precautions and a disclaimer. On 23 December 2026 the owner chose reading and sending from the start, with one limit: Vayad must read only the client's emails, never the whole inbox.

**Goals**
- Connect once in Automation: choose a provider, read one page, accept, sign in.
- Vayad sends the reminders the person approved, from their own address, without asking again.
- Vayad stops when the client replies.
- Vayad reads as little as each provider allows.

**Not goals.** Reading what an email says, answering clients, sorting or deleting mail, chasing people Vayad has not emailed, business-workspace collection (it needs numbered invoices, which are not available yet).

**It has failed if** Vayad opens an email that is not from the client, reminds a client who has already replied in the conversation, sends the same reminder twice, or sends after someone pressed Pause.

## What it follows up

Numbered invoices cannot be issued in Vayad yet. So a follow-up belongs to something the person already sent with Email to client. It uses that email's client, amount and due date. When invoice issuing arrives, the same follow-ups can use it.

## What the person sees

1. **Automation**, at the top: "Follow up automatically", with the provider logos.
2. **One page to accept** before the provider's own sign-in. The text is below.
3. **After emailing a client:** a "Follow up" switch with the dates it will send. The first version offers 3 days before the due date, on the due date and 7 days after, each of which can be turned off. The wording of each reminder can be read and changed before turning it on.
4. **Automation then lists each follow-up:** client, next date, last check, Pause. One switch pauses everything.

## Reading only the client

No provider offers a permission limited to certain people. The permission covers the mailbox, so the limit is in Vayad.

| Provider | Permission | What Vayad does with it | What the provider itself blocks |
| --- | --- | --- | --- |
| Gmail | `gmail.metadata` with `gmail.send` | Opens the one conversation it started, by its id | The text of emails |
| Outlook | `Mail.ReadBasic` with `Mail.Send` | Asks for emails from the client's address since the last send | The text of emails |
| Yahoo, iCloud, others | The app password | Searches for emails from the client's address since the last send, and takes only the sender, date and reply headers | Nothing: an app password opens the whole mailbox |

Rules:

1. Vayad looks only moments before a reminder is due, never in between.
2. One file does all reading. It needs a client address and a sent email, and has no way to list an inbox. Tests fail if it asks a provider for anything else.
3. It keeps three things: that a reply came, when, and from which client. No subject and no text is kept or logged.
4. If the check fails or is unclear, the reminder is not sent. The person is told.
5. Nothing read goes to the AI, to advertising or to a person at Vayad.
6. Each follow-up shows its checks, so the person can see what was looked at.

## The page to accept

> **Let Vayad follow up for you**
>
> **Vayad will**
> - Send the reminders you turn on, from your address
> - Check for a reply from that client just before each one
> - Stop when they reply
>
> **Vayad won't**
> - Look at emails from anyone else
> - Open what an email says
> - Change or delete your mail
>
> **Before you agree**
> - Google will describe this as access to your mailbox. It has no "clients only" choice, so Vayad sets that limit itself.
> - Reminders go out without asking you again. Check the client, amount and dates first.
> - Vayad can't see payments. Turn a follow-up off when you're paid.
> - A reply from a different address can be missed.
> - You're responsible for what is sent in your name.
>
> ☐ I understand, and I allow Vayad to send and check for replies
>
> **Continue to Google**

The provider's name changes with the choice. For an app password, the first point says the password can open the whole mailbox. For Gmail, the fourth point adds that a brand-new email, rather than a reply, can be missed. The version accepted and the time are recorded. A changed page has to be accepted again. The box starts empty.

## Approaches

| | Trade-off |
| --- | --- |
| **1. Check headers just before sending** (proposed) | Reads the least. Gmail and Outlook themselves block the text. A client who writes "I paid" stops the reminders, but Vayad does not know why. |
| 2. Read the client's emails in full | Could tell "paid" from "please wait". Holds private text, needs the wider Gmail permission, and a mistake exposes far more. |
| 3. Watch the inbox all the time | Fastest to notice replies. Works against the owner's limit. |

## How it runs

- A scheduled job looks for due follow-ups. The one job today runs once a day at 01:00 Manila time, so this needs its own hourly schedule.
- The job has no signed-in person, and today every mailbox action needs one. A new database login can open only a mailbox with a current acceptance and a due follow-up, and can do nothing else.
- Each reminder is claimed before it is sent, so two runs cannot send it twice. An unknown result is never retried on its own.
- Reminders go out between 09:00 and 17:00 in the person's time zone, at most one a day to a client. After a missed day, only the latest one is sent.
- Pause, disconnect, a lapsed plan, a withdrawn acceptance or a deleted account stops the next send.
- A master switch turns all automatic sending off. It starts off.

## Before each provider can go live

- **Gmail:** Google's verification and security assessment, repeated every year. The clients-only limit does not remove this. It starts switched off, and can be tried with test accounts first.
- **Outlook:** a Microsoft app registration.
- **Yahoo, iCloud, others:** the hosting must allow mail connections. Not tested yet.
- The page to accept, the terms and the privacy policy need a lawyer's review. The app's own text changes first, because it says today that Vayad never reads mail.

## Calls made while designing (not the owner's)

- Read headers only, instead of the client's full emails.
- Follow up on emailed estimates until numbered invoices exist.
- Existing send-only mailboxes stay send-only until their owner accepts this page and connects again.
- Premium only, like sending from a mailbox.
