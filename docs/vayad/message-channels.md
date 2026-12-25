# Reminders on WhatsApp, Messenger, Instagram, Viber, Telegram, LINE and SMS

Read on 25 December 2026. Most official pages could only be read through search extracts and the platforms' own code on GitHub, so open the
real page again before switching anything on. This is a summary for builders, not legal advice.

## Two ways to send

1. **Ready to send (works today).** Vayad prepares the reminder and says when its day has come. The person opens the other app with the text in
   place, reads it and presses send there. No approval is needed from any platform. Vayad can't know whether it was sent, so it asks.
   Code: `features/send/{message,links}.ts`, shared cases in `contracts/messages/cases.json`, plans in `services/api/message_plans.py`.
2. **Automatic.** Only through each platform's official service, with an approved account, the client's recorded agreement, and a switch that stays
   off until the owner turns it on. Personal accounts are never automated.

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

- It names the business, the estimate, the amount and the due date. No offers, no threats, never Vayad as the collector.
- Personal texts to Philippine numbers go without links, because at least one network blocks them.
- Automatic reminders need the client's own agreement for that app, with its date and wording, and stop at once on STOP or its equivalents,
  when the estimate is paid or archived, and when the owner pauses. They go out between 9:00 and 20:00 in the client's time, at most three a week.
- The owner sees and approves every text and every client before automatic sending starts (Google Play spam policy, Apple 5.1.2).
- The apps never ask for permission to read or send SMS or to read all contacts.
- India stays "ready to send" only.
