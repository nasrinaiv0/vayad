import {useId, useState, type FormEvent} from 'react';
import {usePreferences} from '../../lib/preferences';
import {isAddress} from '../../lib/emailAddress';
import {PhoneField, phoneEntry, phoneOf} from '../clients/PhoneField';
import {readUsername} from '../clients/reach';
import type {Missing} from './links';

const LABEL: Record<Missing, string> = {email: 'Email address', phone: 'Phone number', messenger: 'Messenger username', instagram: 'Instagram username', telegram: 'Telegram username'};
const WRONG: Record<Missing, string> = {email: 'Check the email address.', phone: 'Check the phone number and its country.',
  messenger: 'Paste their profile link or type their username.', instagram: 'Paste their profile link or type their username.', telegram: 'Paste their profile link or type their username.'};

/** Asks for the one thing an app needs to open the right chat. */
export function AskStep({form, missing, client, onDone}: {form: string; missing: Missing; client: string; onDone: (value: string) => void}) {
  const [{country}] = usePreferences();
  const field = useId();
  const [phone, setPhone] = useState(() => phoneEntry('', country));
  const [text, setText] = useState('');
  const [wrong, setWrong] = useState(false);
  const read = (): string | null => {
    if (missing === 'phone') return phoneOf(phone);
    if (missing === 'email') return isAddress(text.trim()) ? text.trim() : null;
    return readUsername(missing, text);
  };
  function submit(event: FormEvent) {
    event.preventDefault();
    const value = read();
    if (value) onDone(value); else setWrong(true);
  }
  const problem = wrong ? WRONG[missing] : '';
  return <form id={form} className="form-stack" onSubmit={submit} noValidate>
    {missing === 'phone' ? <PhoneField id={field} label={LABEL.phone} value={phone} onChange={next => { setPhone(next); setWrong(false); }} problem={problem} autoFocus/>
      : <div className="field"><label className="field-label" htmlFor={field}>{LABEL[missing]}</label>
        <input id={field} data-autofocus type={missing === 'email' ? 'email' : 'text'} inputMode={missing === 'email' ? 'email' : 'url'} autoCapitalize="none" autoCorrect="off"
          spellCheck={false} autoComplete="off" maxLength={254} placeholder={missing === 'email' ? 'client@example.com' : 'Username or profile link'} value={text}
          aria-invalid={wrong} aria-describedby={problem ? field + '-note' : undefined} onChange={event => { setText(event.target.value); setWrong(false); }}/>
        {problem && <p id={field + '-note'} role="alert" className="field-error">{problem}</p>}</div>}
    {client && <p className="field-hint">{`Vayad keeps it for ${client}, so you’re asked only once.`}</p>}
  </form>;
}
