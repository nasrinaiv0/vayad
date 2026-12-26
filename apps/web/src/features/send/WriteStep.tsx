import {useId} from 'react';
import {LockKeyhole} from 'lucide-react';
import {Bone} from '../../components/ui/Skeletons';
import {Icon} from '../../components/ui/primitives';
import {channelLabel} from '../automation/channels';
import {wayTo, type Place} from './apps';
import type {Device, Opening, Reach} from './links';
import {factsText, reminderText, shortFacts, shortReminder, type Reminder} from './message';

export type Facts = Omit<Reminder, 'words'>;
/** As long as the service keeps for a planned message. */
export const LONGEST_WORDS = 500;

/** The message exactly as the app gets it, or null while its amount is still being worked out or a detail is missing. */
export function openingOf(place: Place, to: Reach, words: string, facts: Facts, subject: string, device: Device): Opening | null {
  const reminder = {...facts, words};
  const way = wayTo(place, to, {text: reminderText(reminder), short: shortReminder(reminder), subject}, device);
  return 'opening' in way ? way.opening : null;
}

/** Why the client reads something else than what is written here, or what the person has to do in the other app. */
function noteFor(place: Place, {paste, pick, text}: Opening, facts: Facts, device: Device): string {
  if (place === 'viber' && facts.payments.length) return 'You choose the chat in Viber. It takes 200 characters, so your payment details stay out.';
  if (place === 'sms' && /https?:/i.test(factsText(facts)) && !/https?:/i.test(text)) return 'Links stay out, because many networks in the Philippines block texts with a link.';
  if (place === 'sms' && device === 'iphone') return 'The message is copied too. If the text is missing there, paste it.';
  if (place === 'share' || place === 'copy') return '';
  if (paste) return `${channelLabel(place)} can’t take the text from Vayad. It’s copied for you, so paste it in the chat.`;
  return pick ? `You choose the chat in ${channelLabel(place)}.` : '';
}

/** The whole message as one bubble. The person's words on top, and below them the facts that Vayad keeps right. */
export function WriteStep({place, to, words, facts, subject, device, onWords}: {
  place: Place; to: Reach; words: string; facts: Facts | null; subject: string; device: Device; onWords: (words: string) => void;
}) {
  const id = useId();
  const field = <textarea id={id} rows={3} maxLength={LONGEST_WORDS} value={words} dir="auto" data-autofocus onChange={event => onWords(event.target.value)}/>;
  if (!facts) return <div className="letter"><label className="visually-hidden" htmlFor={id}>Your message</label>{field}
    <div className="letter-facts" role="status" aria-label="Adding the amount"><Bone w="70%"/><Bone w="40%"/></div></div>;
  const opening = openingOf(place, to, words, facts, subject, device);
  const plain = wayTo(place, to, {text: factsText(facts), short: shortFacts(facts), subject}, device);
  const locked = 'opening' in plain ? plain.opening.text : factsText(facts);
  // An app with less room, or one that drops some signs, changes the words. Then the result is shown as well.
  const changed = opening !== null && opening.text !== [words.trim(), locked].filter(Boolean).join('\n\n');
  const note = opening ? noteFor(place, opening, facts, device) : '';
  return <>
    <div className="letter">
      <label className="visually-hidden" htmlFor={id}>Your message</label>{field}
      <div className="letter-facts" role="group" aria-label="Added by Vayad">
        <p dir="auto">{locked}</p>
        <small><Icon as={LockKeyhole} size={13}/>Vayad adds this part.</small>
      </div>
    </div>
    {changed && <div className="letter-exact"><p className="field-label" id={id + 'exact'}>Your client reads</p><p dir="auto" aria-labelledby={id + 'exact'}>{opening.text}</p></div>}
    {note && <p className="send-note">{note}</p>}
  </>;
}
