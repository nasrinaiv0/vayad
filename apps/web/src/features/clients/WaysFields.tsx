import {useId, useState} from 'react';
import {ChevronDown} from 'lucide-react';
import {Icon, SwitchRow} from '../../components/ui/primitives';
import {CHANNELS} from '../automation/channels';
import {PhoneField, phoneEntry, phoneOf, type PhoneEntry} from './PhoneField';
import {readUsername, type Handle, type Ways} from './reach';

const HANDLES: ReadonlyArray<{app: Handle; label: string}> = [
  {app: 'messenger', label: 'Messenger username'}, {app: 'instagram', label: 'Instagram username'}, {app: 'telegram', label: 'Telegram username'}];

/** What the person types about the ways to reach a client, before it is checked. */
export type WaysEntry = Omit<Ways, 'phone'> & {phone: PhoneEntry};
export type WaysProblem = Handle | 'phone';
export const waysEntry = (ways: Ways, home: string): WaysEntry => ({...ways, phone: phoneEntry(ways.phone, home)});

/** The ways as they are stored, or the first field that can't be right. */
export function readWays(entry: WaysEntry): {ways: Ways} | {problem: WaysProblem} {
  const phone = phoneOf(entry.phone);
  if (phone === null) return {problem: 'phone'};
  const names = {messenger: '', instagram: '', telegram: ''};
  for (const {app} of HANDLES) {
    const name = readUsername(app, entry[app]);
    if (name === null) return {problem: app};
    names[app] = name;
  }
  return {ways: {...names, phone, channel: entry.channel, opted_out: entry.opted_out}};
}

/** The number, and behind one button everything that only some clients need. */
export function WaysFields({value, onChange, problem, readOnly}: {value: WaysEntry; onChange: (next: WaysEntry) => void; problem: WaysProblem | null; readOnly: boolean}) {
  const id = useId();
  const [open, setOpen] = useState(value.messenger !== '' || value.instagram !== '' || value.telegram !== '' || value.channel !== '' || value.opted_out);
  const shown = open || (problem !== null && problem !== 'phone');
  return <>
    <PhoneField id={id + 'phone'} label="Phone (optional)" value={value.phone} onChange={phone => onChange({...value, phone})} readOnly={readOnly}
      problem={problem === 'phone' ? 'Check the phone number and its country.' : ''} note="For WhatsApp, Telegram and text messages."/>
    <button type="button" className="more-ways" aria-expanded={shown} aria-controls={id + 'more'} onClick={() => setOpen(on => !on)}>
      More ways to reach them<Icon as={ChevronDown} size={18}/></button>
    <div id={id + 'more'} className="form-stack" hidden={!shown}>
      <p className="field-hint">Type a username or paste a link to their profile.</p>
      {HANDLES.map(({app, label}) => <div key={app} className="field"><label className="field-label" htmlFor={id + app}>{label}</label>
        <input id={id + app} name={app} inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="off" maxLength={300} placeholder="@dirk"
          value={value[app]} readOnly={readOnly} aria-invalid={problem === app} aria-describedby={problem === app ? id + app + '-note' : undefined} onChange={event => onChange({...value, [app]: event.target.value})}/>
        {problem === app && <p id={id + app + '-note'} role="alert" className="field-error">Paste their profile link or type their username.</p>}</div>)}
      <label className="field"><span className="field-label">They like best</span>
        <select value={value.channel} disabled={readOnly} onChange={event => onChange({...value, channel: CHANNELS.find(({value: app}) => app === event.target.value)?.value ?? ''})}>
          <option value="">No preference</option>{CHANNELS.map(({value: app, label}) => <option key={app} value={app}>{label}</option>)}</select></label>
      <SwitchRow label="Don’t send reminders" checked={value.opted_out} disabled={readOnly} onChange={opted_out => onChange({...value, opted_out})}/>
      <p className="field-hint">With this on, Vayad prepares no reminders for this client.</p>
    </div>
  </>;
}
