# Reminders on WhatsApp, Messenger, Instagram, Viber, Telegram, LINE and SMS

Read on 25 December 2026. Most official pages could only be read through search extracts and the platforms' own code on GitHub, so open the
real page again before switching anything on. This is a summary for builders, not legal advice.

## Two ways to send

1. **Ready to send (works today).** Vayad prepares the reminder and says when its day has come. The person opens the other app with the text in
   place, reads it and presses send there. No approval is needed from any platform. Vayad can't know whether it was sent, so it asks.
   Code: `features/send/{message,links}.ts`, shared cases in `contracts/messages/cases.json`, plans in `services/api/message_plans.py`.
2. **Automatic (built, switched off).** Only through each platform's official service, from the business's own account, after the client agreed on
   their own page and the person saw every text and turned on "Send for me". Personal accounts are never automated.

## What each app allows

| App | Ready to send | Automatic |
| --- | --- | --- |
| Email | `mailto:` with the text | Connected mailbox (built, off) |
| WhatsApp | `wa.me/<number>?text=`, or pick a chat | WhatsApp Business Platform: business verification, app review, approved template, the client agreed |
| Messenger | Copy, then open `m.me/<username>` | Only after the client writes to the business's Page. Reminders after 24 hours are unconfirmed |
| Instagram | Copy, then open the profile's chat | Not possible: only answers within 24 hours |
| Viber | `viber://forward?text=`, 200 characters, the person picks the chat | A paid contract with Viber or a partner |
| Telegram | `t.me/<username>?text=` or by number | A bot, after the client presses Start. Free |
| LINE | `line.me/R/share?text=`, phones only | The business's own Official Account, after the client adds it |
| SMS | `sms:` link; on iPhone the text is also copied, because Apple documents only the number | A provider account with a registered sender name |

## Rules for every reminder

- It names the business, the invoice, the amount and the due date. No offers, no threats, never Vayad as the collector.
- Personal texts to Philippine numbers go without links, because at least one network blocks them.
- Automatic reminders need the client's own agreement for that app, with its date and wording, and stop at once on STOP or its equivalents,
  also the follow-ups by email to the same address,
  when the invoice is paid or archived, and when the owner pauses. They go out between 9:00 and 20:00 in the client's time, at most 3 messages in 7 days and 10 in 30 days
  for one client, over every app together.
- The owner sees and approves every text and every client before automatic sending starts (Google Play spam policy, Apple 5.1.2).
- The apps never ask for permission to read or send SMS or to read all contacts.
- India stays "ready to send" only.

## What the owner does before a way can be switched on

Every switch is off. Do these steps in this order, one way at a time, Telegram first. Costs are estimates from December 2026. Read the
service's own price page before you decide. Vayad pays nothing for the messages: each business has its own account and pays its own service.

### First, for every way

1. Publish the additions to the privacy policy, the terms and the list of companies that receive data. The exact sentences are in the handoff.
2. Merge the change and apply `supabase/migrations/20261226020000_message_channels.sql` to the live database just before that. It adds tables
   and functions only. The app that is live today keeps working with it.
3. Create the database login `vayad_message_login`: `noinherit`, no other rights, may only set the role `vayad_message_runner`. Keep its address in
   `VAYAD_MESSAGES_DATABASE_URL`.
4. Check that these settings of the mailboxes and follow-ups exist: `VAYAD_MAIL_CREDENTIAL_KEYS`, `VAYAD_MAIL_CREDENTIAL_ACTIVE_KEY`,
   `VAYAD_MAIL_STATE_KEY`, `VAYAD_PUBLIC_ORIGIN` and `CRON_SECRET`.
5. Set `VAYAD_MESSAGES_ENABLED=1` together with the switch of the first way. Only the value `1` counts.
6. Connect an account of your own, ask a client record that is really you, and let one reminder arrive. Then reply STOP and check that the page
   says the reminders are off. Send START and check that "Send for me" asks for your approval again.

### 1. Telegram, `VAYAD_TELEGRAM_ENABLED=1`

- **Needs:** nothing from Vayad's owner. Each business makes its own bot with BotFather in about five minutes.
- **Costs:** free.
- **Good to know:** a client presses Start in Telegram once. Telegram expects every bot to have a privacy policy, so Vayad's policy must cover this.

### 2. LINE, `VAYAD_LINE_ENABLED=1`

- **Needs:** nothing from Vayad's owner. Each business has a LINE Official Account with the Messaging API. LINE offers none in the European Union.
- **Costs:** a free plan with a monthly number of messages, then paid plans. The price in the Philippines was not found.
- **Good to know:** the client adds the account and sends a code that Vayad shows. Useful for clients in Japan, Thailand and Taiwan.

### 3. WhatsApp, `VAYAD_WHATSAPP_ENABLED=1`

- **Needs:** each business has a verified business at Meta, its own app there, a phone number that is not used in the WhatsApp app, a payment method
  and an approved utility template. This takes days or weeks. Vayad shows the template's name and text to copy.
- **Costs:** Meta bills the business. About USD 0.012 for each reminder to the Philippines, from other companies' copies of the price list.
- **Good to know:** a business that can't do the setup itself has to wait until Vayad is a Meta Tech Provider with its own review. That is a
  separate project and not part of this.

### 4. SMS in the Philippines, `VAYAD_SEMAPHORE_ENABLED=1`

- **Needs:** a Philippine lawyer confirms the rules first: consent, the sender name, the hours, and keeping the records of a yes and a stop for six
  months or longer. Each business has a Semaphore account, credits and an approved sender name of at most 11 letters and numbers. Approval takes
  about one to two weeks.
- **Costs:** about PHP 0.56 for each part of 160 characters. A reminder is often two or three parts. Vayad shows the number.
- **Good to know:** clients can't reply to a sender name, so they stop on their page. Texts with a link or a phone number are blocked by the
  networks, so Vayad doesn't send those by itself. Semaphore drops texts that start with "test" without saying so.

### 5. SMS in other countries, `VAYAD_TWILIO_ENABLED=1`

- **Needs:** the same check by a lawyer for each country. Each business has a Twilio account and a number or a registered sender name.
- **Costs:** Twilio's price for each country and part. Read its price page.
- **Good to know:** a number waits until Vayad has received one text message that was sent to it, so that no STOP gets lost. Nobody can reply to a sender
  name, and Vayad can't see whether a Messaging Service has a number. Those texts name the business and the client's page instead of STOP.

Messenger, Instagram and Viber stay "ready to send". India stays "ready to send" on every way.

To switch a way off again, remove its setting and deploy. Nothing goes out from then on. Clients can still open their page and stop, and people can
still disconnect their account.

## How it works

| Part | Where |
| --- | --- |
| A business connects its account | Settings, Message apps. `services/api/message_connections.py`. One harmless read call checks the access before it is sealed with the mail keys. No answer and no log contains it. Disconnecting deletes it |
| The client agrees or stops | `/#reminders/<key>`, `services/api/message_choice.py`. Without an account. The date, the wording's version and the way are kept |
| The person turns on "Send for me" | `services/api/message_channels.py`. The yes holds a fingerprint of the client, the ways, the days and every text. Any change needs a new yes |
| The schedule | `/api/v1/automation/internal/messages` every 15 minutes, `services/api/message_runner.py`. Take, decide, send once, record |
| Replies and proof of set-up | `/api/v1/message-apps/in/<account>`, `services/api/channels/webhooks.py`. Signed by the service, and each notice counts once |
| The services | `services/api/channels/{telegram,whatsapp,line,semaphore,twilio}.py`. Fixed addresses, short time limits, no redirects, no retries |

A reminder is sent at most once. When the answer of a service is lost, the result is "unclear", nothing is sent again, and the person is asked to
check. "Accepted" means that the service took the message. Nobody promises delivery.

A link proves that someone who has the link said yes, and the business has it too. For Telegram and LINE the chat itself proves who it is. For
WhatsApp and SMS it doesn't, so the page asks the client to say yes only if the number is theirs.

After a stop the link isn't enough any more:

- The business no longer gets the link of a client who stopped.
- On WhatsApp, and for SMS from a Twilio number, a client starts again by sending START from the same number. In Telegram and LINE it has to be the
  same chat.
- A client who wrote STOP in one app can't be started again in another one, also not under another number, until they write START where they stopped.
- Semaphore can't hear replies. There a client who stopped on the page can start again on the page. This is the one place where the link is enough.
- A client who is saved twice with the same number is one person. The limits and a stop count for all of those records, also a new one.
- A clear stop ends every way and the emails. A longer message with a word such as "stop" somewhere in it only ends the way it came by, and the
  person sees that the client stopped there. The words are in `services/api/channels/stop_words.py`.
- WhatsApp writes some numbers another way than people save them, for example in Mexico. Vayad keeps the form that WhatsApp names when it takes a
  message, and recognises replies by both. Not yet seen in a real notice from Meta.
- While an account is disconnected nobody hears a STOP. When it is connected again, its clients say yes again. Telegram keeps what was written
  for a day and passes it on. Semaphore hears no replies, so there a yes stays.
- The person approves the texts again after every new yes. An approval from before the stop doesn't count.

## Rehearse it

Everything runs with stand-ins. No test or script calls a real service.

- `python -m pytest services/api/tests/test_message_*.py`
- `supabase/tests/message-channels.sql` and `message-channels-race.sh` test the migration in a disposable database.
- `python -m tools.verify_message_channels` connects, asks, sends, stops and disconnects through the real API on a disposable database. CI runs it in
  the invoice foundation job.
- `apps/web/tests/{message-apps,reminders-page}.spec.ts` check the screens.

## Not decided or not confirmed

- Apple and Google have not confirmed that one approval of all texts at the start is enough. Say in the review notes how it works: the person sees every
  text and client first, the client agrees themselves, and both can stop at any time.
- The rules for payment reminders differ by country. This is a summary, not legal advice.
