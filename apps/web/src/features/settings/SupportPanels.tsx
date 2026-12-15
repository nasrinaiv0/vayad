import {useState} from 'react';
import type {Route} from '../../lib/router';
import {ServiceStatus} from './ProviderPanels';
import {Block, Info} from './SettingsParts';

export function ContactSupport({onOpen}: {onOpen: (route: Route) => void}) {
  const address: unknown = import.meta.env.VITE_VAYAD_SUPPORT_EMAIL;
  const configured = typeof address === 'string' && /^[A-Za-z0-9._+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,63}$/.test(address);
  return <div className="card panel-card"><p>{configured ? 'Open your email app to contact support.' : 'A direct support address is unavailable in this build.'}</p>
    <div className="button-row">{configured && <a className="button secondary" href={'mailto:' + address}>Email support</a>}
      <button type="button" className="button secondary" onClick={() => onOpen({view: 'help'})}>Open Help Center</button>
      <button type="button" className="button secondary" onClick={() => onOpen({view: 'settings', section: 'report'})}>Copy diagnostics</button></div></div>;
}


export function Report() {
  const [message, setMessage] = useState('');
  const diagnostics = ['Vayad web · draft-only', 'Viewport: ' + window.innerWidth + '×' + window.innerHeight, 'Theme: ' + (document.documentElement.dataset.theme ?? 'system'),
    'Reduced motion: ' + matchMedia('(prefers-reduced-motion: reduce)').matches, 'Online: ' + navigator.onLine, 'Route: ' + window.location.hash.replace(/\/[A-Za-z0-9_-]+$/, '/…')].join('\n');
  return <div className="card panel-card">
    <p>Copy these anonymous diagnostics into your report. They contain no names, emails or amounts.</p>
    <label className="field"><span className="field-label">Diagnostics</span><textarea readOnly rows={6} value={diagnostics}/></label>
    <button type="button" className="button secondary" onClick={() => void navigator.clipboard.writeText(diagnostics).then(() => setMessage('Copied.'), () => setMessage('Select the text and copy it.'))}>Copy diagnostics</button>
    <p role="status" className="field-hint">{message}</p>
  </div>;
}


export function Licenses() {
  const items: ReadonlyArray<[string, string]> = [['React', 'MIT'], ['Supabase JS', 'MIT'], ['Lucide icons', 'ISC'], ['Nunito & Geist Mono', 'SIL Open Font License 1.1'], ['Cinzel & Playfair Display', 'SIL Open Font License 1.1'],
    ['Channel logos (simple-icons, gilbarbara/logos)', 'CC0 1.0; trademarks of their owners'], ['Microsoft Outlook icon', 'Trademark of Microsoft'],
    ['FastAPI', 'MIT'], ['Pydantic', 'MIT'], ['ReportLab', 'BSD'], ['Segno', 'BSD'], ['PyJWT', 'MIT'], ['Vite', 'MIT']];
  return <ul className="card grouped">{items.map(([name, license]) => <li key={name} className="grouped-row"><span className="grouped-label">{name}</span><span className="grouped-note">{license}</span></li>)}</ul>;
}


export function HelpAbout({onOpen}: {onOpen: (route: Route) => void}) {
  return <div className="panel-stack">
    <Block anchor="contact" title="Contact support"><ContactSupport onOpen={onOpen}/></Block>
    <Block anchor="report" title="Report a problem"><Report/></Block>
    <Block anchor="status" title="Service status"><ServiceStatus/></Block>
    <Block anchor="about" title="About Vayad">
      <Info rows={[['App', 'Vayad web, draft-only build'], ['Interface language', 'English'], ['Legal', 'Terms, privacy and retention drafts are under review']]}
        note="No version number is published for this build yet."/>
      <div className="button-row">
        <button type="button" className="button secondary" onClick={() => onOpen({view: 'settings', section: 'terms-of-service'})}>Terms of Service</button>
        <button type="button" className="button secondary" onClick={() => onOpen({view: 'settings', section: 'privacy-policy'})}>Privacy Policy</button>
      </div>
    </Block>
    <Block anchor="licenses" title="Licenses & acknowledgments"><Licenses/></Block>
  </div>;
}
