import {useState} from 'react';
import {Image, LayoutTemplate, LifeBuoy} from 'lucide-react';
import {Dialog} from '../../components/ui/Dialog';
import {useSettingsStatus} from '../settings/ProviderPanels';
import {ToggleRow} from '../settings/SettingsParts';
import {AI_NAMES, type AiFeature, type AiState} from './consoleData';
import type {Save} from './useConsole';

const FEATURES = [
  {id: 'designs', icon: LayoutTemplate, sub: 'Invoice templates made from a description'},
  {id: 'backgrounds', icon: Image, sub: 'Artwork behind a template, about $0.03 each'},
  {id: 'help', icon: LifeBuoy, sub: 'Answers to three preset questions'},
] as const satisfies readonly {id: AiFeature; icon: typeof Image; sub: string}[];
const MAX_LIMIT = 1000;

export function ConsoleAi({ai, busy, save}: {ai: AiState; busy: boolean; save: Save}) {
  const {state: server} = useSettingsStatus();
  const [confirming, setConfirming] = useState(false);
  const setup = server.data?.ai_setup;
  const change = (feature: AiFeature, on: boolean) => save({type: 'ai', feature, on}, `${AI_NAMES[feature]} turned ${on ? 'on' : 'off'}.`);
  return <section className="panel-stack" aria-label="AI">
    <ul className="card grouped">{FEATURES.map(({id, icon, sub}) => <ToggleRow key={id} icon={icon} title={AI_NAMES[id]} checked={ai[id]} disabled={busy}
      sub={ai[id] && setup && !setup[id] ? 'On, but not set up on the server yet' : sub}
      onChange={on => on && id === 'backgrounds' ? setConfirming(true) : void change(id, on)}/>)}</ul>
    <DailyLimit key={ai.daily_limit ?? 'none'} ai={ai} busy={busy} save={save}/>
    <Dialog open={confirming} onClose={() => setConfirming(false)} busy={busy} size="sm" title="Turn on AI backgrounds?"
      description="Each background costs about $0.03 from your OpenRouter balance. The daily limit covers all AI requests together.">
      <button type="button" className="button primary" disabled={busy} onClick={() => void change('backgrounds', true).then(() => setConfirming(false))}>Turn on</button>
    </Dialog>
  </section>;
}

function DailyLimit({ai, busy, save}: {ai: AiState; busy: boolean; save: Save}) {
  const [value, setValue] = useState(ai.daily_limit === null ? '' : String(ai.daily_limit));
  const limit = /^\d{1,4}$/.test(value) ? Number(value) : 0;
  const valid = limit >= 1 && limit <= MAX_LIMIT;
  const hint = value !== '' && !valid ? `Choose a number from 1 to ${MAX_LIMIT}.`
    : ai.daily_limit === null ? 'AI stays off until you save a limit.'
    : `${ai.used} used in the last 24 hours, by everyone together.`;
  return <form className="card panel-card" onSubmit={event => {
    event.preventDefault();
    if (valid) void save({type: 'limit', limit}, `Daily limit set to ${limit}.`);
  }}>
    <label className="field"><span className="field-label">AI requests allowed in 24 hours</span>
      <span className="console-limit"><input inputMode="numeric" value={value} maxLength={4} aria-describedby="console-limit-hint"
        aria-invalid={value !== '' && !valid} onChange={event => setValue(event.target.value)}/>
      <button type="submit" className="button secondary" disabled={busy || !valid || limit === ai.daily_limit}>Save limit</button></span></label>
    <p id="console-limit-hint" className="fine-print">{hint}</p>
  </form>;
}
