import {useState} from 'react';
import {ChevronDown, LifeBuoy, Mail} from 'lucide-react';
import {Icon} from '../../components/ui/primitives';
import type {Route} from '../../lib/router';
import {android} from '../../utils/android';
import '../help/help.css';
import {ServiceStatus} from './ProviderPanels';
import {Block} from './SettingsParts';
import {supportEmail} from './supportEmail';

/** The commit this copy was built from, so a report names the exact version. */
const REVISION: string = import.meta.env.VITE_REVISION;

export function HelpAbout({onOpen}: {onOpen: (route: Route) => void}) {
  return <div className="panel-stack">
    <Block anchor="contact" title="Contact support"><ContactSupport onOpen={onOpen}/></Block>
    <Block anchor="report" title="Report a problem"><Report/></Block>
    <Block anchor="status" title="Service status"><ServiceStatus/></Block>
    <Block anchor="about" title="About Vayad">
      <div className="card panel-card">
        <dl className="facts">
          <div><dt>Made by</dt><dd>NasrinAI</dd></div>
          <div><dt>Version</dt><dd>{REVISION}</dd></div>
        </dl>
        <p className="fine-print">Vayad prepares drafts and estimates. It doesn’t issue tax invoices or collect payments.</p>
      </div>
    </Block>
    <Block anchor="licenses" title="Licenses & acknowledgments"><Licenses/></Block>
  </div>;
}

function ContactSupport({onOpen}: {onOpen: (route: Route) => void}) {
  return <div className="card panel-card">
    <p>A person reads every message. Leave out passwords, codes, client details and bank information.</p>
    <a className="support-contact" href="mailto:support@nasrinai.com">support@nasrinai.com</a>
    <div><button type="button" className="button secondary" onClick={() => onOpen({view: 'settings', section: 'help'})}><Icon as={LifeBuoy} size={17}/> Open Help Center</button></div>
  </div>;
}

/** Facts about this device that help with a fault. Never an address, a name or anything a person typed. */
const diagnostics = () => [
  (android ? 'Vayad for Android' : 'Vayad web') + ' · ' + REVISION,
  'Screen: ' + window.innerWidth + '×' + window.innerHeight,
  'Theme: ' + (document.documentElement.dataset.theme ?? 'system'),
  'Reduced motion: ' + (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'on' : 'off'),
  'Connection: ' + (navigator.onLine ? 'online' : 'offline'),
].join('\n');

function Report() {
  const [message, setMessage] = useState('');
  const [details] = useState(diagnostics);
  async function copy() {
    try {
      await navigator.clipboard.writeText(details);
      setMessage('Copied.');
    } catch {
      setMessage('Select the text and copy it.');
    }
  }
  return <div className="card panel-card">
    <p>Tell us what happened. These device details go with your email, and you can edit them first.</p>
    <label className="field"><span className="field-label">Diagnostics</span><textarea readOnly rows={5} value={details}/></label>
    <div className="button-row">
      <a className="button primary" href={supportEmail('Vayad problem report', 'What happened:\n\n\n' + details)}><Icon as={Mail} size={17}/> Email this report</a>
      <button type="button" className="button secondary" onClick={() => void copy()}>Copy diagnostics</button>
    </div>
    <p role="status" className="field-hint">{message}</p>
  </div>;
}

const LICENSES: ReadonlyArray<readonly [string, string]> = [['React', 'MIT'], ['Supabase JS', 'MIT'], ['Three.js', 'MIT'], ['Lucide icons', 'ISC and MIT'], ['Liquid Glass', 'MIT'],
  ['Nunito & Geist Mono', 'SIL Open Font License 1.1'], ['Cinzel & Playfair Display', 'SIL Open Font License 1.1'],
  ['Gmail logo', 'Trademark of Google'], ['Microsoft logo', 'Trademark of Microsoft'], ['Yahoo logo', 'Trademark of Yahoo'],
  ['Weather data from MET Norway', 'CC BY 4.0'], ['Country and language data', 'Unicode License and LGPL 2.1'],
  ['FastAPI', 'MIT'], ['Pydantic', 'MIT'], ['ReportLab', 'BSD'], ['Segno', 'BSD'], ['PyJWT', 'MIT'], ['Vite', 'MIT']];

function Licenses() {
  return <div className="card help-answers"><details className="help-answer">
    <summary><h3>Work by others in Vayad</h3><Icon as={ChevronDown} size={18}/></summary>
    <div className="help-body">
      <dl className="facts">{LICENSES.map(([name, license]) => <div key={name}><dt>{name}</dt><dd>{license}</dd></div>)}</dl>
      <p><a href="/third-party-notices.txt" target="_blank" rel="noopener noreferrer">Read all license texts</a></p>
    </div>
  </details></div>;
}
