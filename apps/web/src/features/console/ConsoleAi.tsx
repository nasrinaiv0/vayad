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

export function ConsoleAi({ai, busy, save}: {ai: AiState; busy: boolean; save: Save}) {
  const {state: server} = useSettingsStatus();
  const [confirming, setConfirming] = useState(false);
  const setup = server.data?.ai_setup;
  const change = (feature: AiFeature, on: boolean) => save({type: 'ai', feature, on}, `${AI_NAMES[feature]} turned ${on ? 'on' : 'off'}.`);
  return <section className="panel-stack" aria-label="AI">
    <ul className="card grouped">{FEATURES.map(({id, icon, sub}) => <ToggleRow key={id} icon={icon} title={AI_NAMES[id]} checked={ai[id]} disabled={busy}
      sub={ai[id] && setup && !setup[id] ? 'On, but not set up on the server yet' : sub}
      onChange={on => on && id === 'backgrounds' ? setConfirming(true) : void change(id, on)}/>)}</ul>
    <p className="fine-print">{`${ai.used} AI ${ai.used === 1 ? 'request' : 'requests'} in the last 24 hours. Your OpenRouter credit and key limits apply. Vayad adds none.`}</p>
    <Dialog open={confirming} onClose={() => setConfirming(false)} busy={busy} size="sm" title="Turn on AI backgrounds?"
      description="Each background costs about $0.03 from your OpenRouter balance. Only your OpenRouter limits cap the total.">
      <button type="button" className="button primary" disabled={busy} onClick={() => void change('backgrounds', true).then(() => setConfirming(false))}>Turn on</button>
    </Dialog>
  </section>;
}
