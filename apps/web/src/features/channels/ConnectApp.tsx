import {useId, useState, type FormEvent} from 'react';
import {ExternalLink} from 'lucide-react';
import {Dialog} from '../../components/ui/Dialog';
import {Icon, Segmented} from '../../components/ui/primitives';
import {t} from '../../lib/i18n';
import {GUIDE} from './connectSteps';
import {CopyLine} from './CopyLine';
import {appError, connectApp, type MessageApps} from './messageApps';
import {PROVIDER_NAME, WAY_NAME, type Provider, type Way} from './ways';

/** One sheet: what it costs, what to do at the service, and where to paste the result. The service is asked before anything is saved. */
export function ConnectApp({owner, way, providers, apps, onClose, onConnected}: {
  owner: string; way: Way; providers: readonly [Provider, ...Provider[]]; apps: MessageApps; onClose: () => void; onConnected: (apps: MessageApps) => void;
}) {
  const id = useId();
  const [provider, setProvider] = useState(providers[0]);
  const [values, setValues] = useState<Readonly<Record<string, string>>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const {cost, site, steps, fields} = GUIDE[provider];
  const valueOf = (name: string, start = '') => values[provider + name] ?? start;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const typed = fields.map(({name, start}) => [name, valueOf(name, start).trim()] as const);
    if (typed.some(([, value]) => !value)) { setError(t('Fill in every field first.')); return; }
    setBusy(true);
    setError('');
    try { onConnected(await connectApp(owner, provider, Object.fromEntries(typed))); } catch (caught) { setError(appError(caught)); setBusy(false); }
  }

  return <Dialog open size="sm" title={t('Connect {app}', {app: WAY_NAME[way]})} busy={busy} onClose={onClose}
    footer={<><p role="alert" className="inline-error">{error}</p>
      <button type="submit" form={id} className="button primary block" disabled={busy}>{busy ? t('Checking…') : t('Connect')}</button></>}>
    <form id={id} className="sheet-content connect-app" onSubmit={event => void submit(event)} noValidate autoComplete="off">
      {providers.length > 1 && <Segmented label={t('Service')} value={provider} onChange={next => { setProvider(next); setError(''); }} options={providers.map(value => ({value, label: PROVIDER_NAME[value]}))}/>}
      <p className="connect-cost">{cost}</p>
      <ol className="connect-steps">{steps.map(step => <li key={step}>{step}</li>)}</ol>
      <a className="button secondary block" href={site.url} target="_blank" rel="noopener noreferrer">{t('Open {site}', {site: site.name})}<Icon as={ExternalLink} size={16}/></a>
      {provider === 'whatsapp' && <><CopyLine label={t('Template name')} value={apps.template_name}/><CopyLine label={t('Template text')} value={apps.template_text}/></>}
      {fields.map(field => <label key={provider + field.name} className="field"><span className="field-label">{field.label}</span>
        <input type={field.secret ? 'password' : 'text'} value={valueOf(field.name, field.start)} readOnly={busy} dir="ltr" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={1000}
          onChange={event => { setValues(all => ({...all, [provider + field.name]: event.target.value})); setError(''); }}/>
        {field.hint && <span className="field-hint">{field.hint}</span>}</label>)}
      <p className="fine-print">{t('Vayad keeps this encrypted, never shows it again and uses it only for the reminders you approve.')}</p>
    </form>
  </Dialog>;
}
