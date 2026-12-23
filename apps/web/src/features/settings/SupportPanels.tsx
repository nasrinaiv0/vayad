import {useState} from 'react';
import type {Route} from '../../lib/router';
import {ServiceStatus} from './ProviderPanels';
import {Block, PolicyLinks} from './SettingsParts';
import {useSubscription} from '../../lib/entitlement';

export function ContactSupport({onOpen}: {onOpen: (route: Route) => void}) {
  const paid = useSubscription();
  return <div className="card panel-card">
    <a className="support-contact" href="mailto:support@nasrinai.com">support@nasrinai.com</a>
    <p className="fine-print">Leave out passwords, codes, client details and bank information.</p>
    {paid ? <div><button type="button" className="button secondary" onClick={() => onOpen({view: 'help'})}>Open Help Center</button></div> : <a className="support-contact" href="/support">Open Help Center</a>}
  </div>;
}

export function Report() {
  const [message, setMessage] = useState('');
  const diagnostics = ['Vayad web · draft-only', 'Viewport: ' + window.innerWidth + '×' + window.innerHeight, 'Theme: ' + (document.documentElement.dataset.theme ?? 'system'),
    'Reduced motion: ' + matchMedia('(prefers-reduced-motion: reduce)').matches, 'Online: ' + navigator.onLine].join('\n');
  async function copy() {
    try {
      await navigator.clipboard.writeText(diagnostics);
      setMessage('Copied.');
    } catch {
      setMessage('Select the text and copy it.');
    }
  }
  return <div className="card panel-card">
    <p>Review these device details before sharing. Copying them won’t send a report.</p>
    <label className="field"><span className="field-label">Diagnostics</span><textarea readOnly rows={6} value={diagnostics}/></label>
    <button type="button" className="button secondary" onClick={copy}>Copy diagnostics</button>
    <p role="status" className="field-hint">{message}</p>
  </div>;
}


export function Licenses() {
  const items: ReadonlyArray<[string, string]> = [['React', 'MIT'], ['Supabase JS', 'MIT'], ['Three.js', 'MIT'], ['Lucide icons', 'ISC and MIT'], ['Liquid Glass', 'MIT'], ['Nunito & Geist Mono', 'SIL Open Font License 1.1'], ['Cinzel & Playfair Display', 'SIL Open Font License 1.1'],
    ['Gmail logo', 'Trademark of Google'], ['Microsoft logo', 'Trademark of Microsoft'], ['Yahoo logo', 'Trademark of Yahoo'], ['Weather data from MET Norway', 'CC BY 4.0'], ['Country and language data', 'Unicode License and LGPL 2.1'],
    ['FastAPI', 'MIT'], ['Pydantic', 'MIT'], ['ReportLab', 'BSD'], ['Segno', 'BSD'], ['PyJWT', 'MIT'], ['Vite', 'MIT']];
  return <>
    <ul className="card grouped">{items.map(([name, license]) => <li key={name} className="grouped-row"><span className="grouped-label">{name}</span><span className="grouped-note">{license}</span></li>)}</ul>
    <p className="fine-print"><a href="/third-party-notices.txt" target="_blank" rel="noopener noreferrer">Read all license texts</a></p>
  </>;
}


export function HelpAbout({onOpen}: {onOpen: (route: Route) => void}) {
  return <div className="panel-stack">
    <Block anchor="contact" title="Contact support"><ContactSupport onOpen={onOpen}/></Block>
    <Block anchor="report" title="Report a problem"><Report/></Block>
    <Block anchor="status" title="Service status"><ServiceStatus/></Block>
    <Block anchor="about" title="About Vayad">
      <div className="card panel-card">
        <p>Vayad by NasrinAI</p>
        <p className="fine-print">Drafts and previews only. These policies are under review.</p>
        <PolicyLinks onOpen={onOpen}/>
      </div>
    </Block>
    <Block anchor="licenses" title="Licenses & acknowledgments"><Licenses/></Block>
  </div>;
}
