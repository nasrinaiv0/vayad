import {useEffect, useState} from 'react';
import type {User} from '@supabase/supabase-js';
import {ChevronLeft, ChevronRight} from 'lucide-react';
import {Dialog} from '../../components/ui/Dialog';
import {Badge, Icon, SearchField, Segmented, Toggle} from '../../components/ui/primitives';
import {getJson, isObject} from '../../lib/api';
import {clearStoredDrafts, deviceKeysFor} from '../../lib/draft';
import {resetPreferences, usePreferences, type Corners, type HomeCurrency, type Preferences, type TextSize, type Theme} from '../../lib/preferences';
import type {Route} from '../../lib/router';
import {formatInstant} from '../../lib/format';
import {useWorkspaceData} from '../../lib/workspace';
import {AutomationStudio} from '../automation/AutomationStudio';
import {PANEL_TITLE, SETTINGS, isPanel, type PanelId, type SettingRow} from './settingsCatalog';

export function Settings({section, user, onOpen}: {section: string | null; user: User | null; onOpen: (route: Route) => void}) {
  const [query, setQuery] = useState('');
  const panel = isPanel(section) ? section : null;
  if (panel) {
    return <section className="settings" aria-labelledby="panel-title">
      <div className="back-header">
        <button type="button" className="icon-button accent" aria-label="Back to settings" onClick={() => onOpen({view: 'settings', section: null})}><Icon as={ChevronLeft} size={22}/></button>
        <h1 id="panel-title">{PANEL_TITLE[panel]}</h1>
      </div>
      <div className={'panel-body' + (panel === 'automation' ? ' wide' : '')}><Panel id={panel} user={user} onOpen={onOpen}/></div>
    </section>;
  }
  const term = query.trim().toLocaleLowerCase();
  const sections = SETTINGS.map(s => ({...s, rows: s.rows.filter(r => !term || (s.title + ' ' + r.label + ' ' + (r.keywords ?? '')).toLocaleLowerCase().includes(term))}))
    .filter(s => s.rows.length);
  return <section className="settings" aria-labelledby="settings-title">
    <div className="page-header"><div className="page-title"><h1 id="settings-title">Settings</h1><p>Preferences, privacy and account</p></div></div>
    <SearchField label="Search settings" value={query} onChange={setQuery} placeholder="Search settings"/>
    {sections.length === 0 && <p className="muted-note" role="status">No settings match “{query}”.</p>}
    <div className="settings-columns">
      {sections.map(s => <section key={s.title} className="settings-group" aria-labelledby={'set-' + s.title}>
        <h2 id={'set-' + s.title}>{s.title}</h2>
        <ul className="card grouped">{s.rows.map(row => <SettingItem key={row.id} row={row} onOpen={onOpen}/>)}</ul>
      </section>)}
    </div>
  </section>;
}

function SettingItem({row, onOpen}: {row: SettingRow; onOpen: (route: Route) => void}) {
  const [prefs, setPref] = usePreferences();
  const content = <><span className="grouped-icon"><Icon as={row.icon} size={19}/></span><span className="grouped-label">{row.label}</span></>;
  const kind = row.kind;
  if (kind.type === 'toggle') {
    return <li className="grouped-row">{content}<Toggle label={row.label} checked={prefs[kind.pref]} onChange={v => setPref(kind.pref, v)}/></li>;
  }
  if (kind.type === 'locked' || kind.type === 'soon') {
    return <li className="grouped-row muted" aria-disabled="true">{content}<span className="grouped-note">{kind.note}</span>{kind.type === 'soon' ? <Badge>Soon</Badge> : <Toggle label={row.label} checked={false} disabled onChange={() => undefined}/>}</li>;
  }
  const go = () => kind.type === 'link' ? onOpen(kind.to === 'help' ? {view: 'help'} : {view: 'templates'}) : onOpen({view: 'settings', section: kind.panel});
  return <li className="grouped-row-wrap"><button type="button" className={'grouped-row' + (row.danger ? ' danger' : '')} onClick={go}>{content}<Icon as={ChevronRight} size={18}/></button></li>;
}

function Panel({id, user, onOpen}: {id: PanelId; user: User | null; onOpen: (route: Route) => void}) {
  const [prefs, setPref] = usePreferences();
  switch (id) {
    case 'theme': return <Choice<Theme> label="Theme" value={prefs.theme} onChange={v => setPref('theme', v)} options={[{value: 'system', label: 'System'}, {value: 'light', label: 'Light'}, {value: 'dark', label: 'Dark'}]}
      note="System follows your device setting."/>;
    case 'text': return <Choice<TextSize> label="Text size" value={prefs.textSize} onChange={v => setPref('textSize', v)} options={[{value: 'default', label: 'Default'}, {value: 'large', label: 'Large'}, {value: 'larger', label: 'Larger'}]}
      note="Scales all text and controls. Browser zoom also works."/>;
    case 'corners': return <Choice<Corners> label="Corner style" value={prefs.corners} onChange={v => setPref('corners', v)} options={[{value: 'default', label: 'Default'}, {value: 'squircle', label: 'Squircle'}]}
      note={typeof CSS !== 'undefined' && CSS.supports('corner-shape', 'squircle') ? 'Squircle uses smooth, continuous corners like iOS app icons.' : 'Squircle isn\'t supported by this browser yet, so default corners are shown.'}/>;
    case 'glass': return <div className="card panel-card"><ul className="toggle-list"><li><span>Translucent dock and composer</span><Toggle label="Liquid Glass" checked={prefs.glass} onChange={v => setPref('glass', v)}/></li></ul>
      <p className="fine-print">Automatically turned off when your device asks to reduce transparency.</p></div>;
    case 'currency': return <Choice<HomeCurrency> label="Home currency" value={prefs.homeCurrency} onChange={v => setPref('homeCurrency', v)} options={[{value: 'PHP', label: 'PHP ₱'}, {value: 'USD', label: 'USD $'}, {value: 'EUR', label: 'EUR €'}]}
      note="Used for new drafts. Amounts in different currencies are never added together."/>;
    case 'terms': return <Choice<string> label="Default payment terms" value={String(prefs.paymentTermsDays)} onChange={v => setPref('paymentTermsDays', parseTerms(v))}
      options={[{value: '7', label: '7 days'}, {value: '14', label: '14 days'}, {value: '30', label: '30 days'}, {value: '60', label: '60 days'}]} note="Applied to new drafts."/>;
    case 'automation': return <AutomationStudio/>;
    case 'automation-history': return <AutomationHistory/>;
    case 'connected': return <Connected/>;
    case 'status': return <ServiceStatus/>;
    case 'report': return <Report/>;
    case 'clear': return <ClearData/>;
    case 'storage': return <Storage owner={user?.id ?? 'guest'}/>;
    case 'licenses': return <Licenses/>;
    case 'profile': return <Info rows={[['Signed in as', user?.email ?? 'Not signed in'], ['Workspace', user ? 'Personal workspace' : 'Guest']]} note="Profile editing arrives with business workspaces."/>;
    case 'plan': return <Info rows={[['Plan', 'Free · draft-only'], ['Templates', '10 free previews · premium designs locked'], ['Issuance', 'Not enabled yet'], ['Automation', 'Preview and dry run only']]} note="Pricing and premium entitlements haven't been finalised."/>;
    case 'numbering': return <Info rows={[['Format', 'INV-0001, assigned in order'], ['When', 'At issuance, atomically on the server'], ['Status', 'Issuance is not enabled yet']]} note="Numbers are never reused or edited after issuance; corrections use credit notes."/>;
    case 'tax': return <Info rows={[['Discounts', 'Per line, as a percentage'], ['Tax', 'Per line, as a percentage'], ['Rounding', 'Half-up at each line, per currency']]} note="Philippine VAT and BIR requirements need qualified review before issuing real invoices."/>;
    case 'sync': return <Info rows={[['Status', user ? 'Saved drafts and clients sync to your private workspace' : 'Sign in to sync drafts and clients'], ['On this device', 'The draft you are editing']]}/>;
    case 'export': return <Export owner={user?.id ?? 'guest'} onOpen={onOpen}/>;
  }
}

function parseTerms(value: string): Preferences['paymentTermsDays'] {
  return value === '7' ? 7 : value === '14' ? 14 : value === '60' ? 60 : 30;
}

function Choice<T extends string>({label, value, onChange, options, note}: {label: string; value: T; onChange: (v: T) => void; options: ReadonlyArray<{value: T; label: string}>; note: string}) {
  return <div className="card panel-card"><Segmented label={label} value={value} onChange={onChange} options={options}/><p className="fine-print">{note}</p></div>;
}

function Info({rows, note}: {rows: ReadonlyArray<readonly [string, string]>; note?: string}) {
  return <div className="card panel-card"><dl className="facts">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>{note && <p className="fine-print">{note}</p>}</div>;
}

function Connected() {
  const rows: ReadonlyArray<[string, string, string]> = [
    ['Gmail', 'Email', 'Send-only permission. Awaiting Google app verification.'],
    ['Microsoft Outlook', 'Email', 'Mail.Send permission. Awaiting Microsoft app registration.'],
    ['PayMongo', 'Payments · QR Ph', 'Merchant onboarding and sandbox review pending.'],
    ['Maya Checkout', 'Payments', 'Merchant onboarding and sandbox review pending.'],
  ];
  return <div className="panel-stack">
    <ul className="card grouped">{rows.map(([name, kind, note]) => <li key={name} className="grouped-row muted">
      <span className="grouped-label"><strong>{name}</strong><small>{kind} · {note}</small></span>
      <Badge>Not connected</Badge>
    </li>)}</ul>
    <p className="fine-print">Vayad never asks for your mailbox password. Connections use OAuth with the least permission needed to send invoices, and can be revoked at any time. Live connections stay off until provider review and your approval.</p>
  </div>;
}

function AutomationHistory() {
  const {state} = useWorkspaceData();
  if (state.status !== 'ready') return <p className="muted-note">No automation activity in this workspace.</p>;
  const items = state.data.clients.flatMap(c => c.activity.filter(a => a.kind.startsWith('automation') || a.kind.startsWith('email')).map(a => ({...a, client: c.name})))
    .sort((a, b) => b.at.localeCompare(a.at)).slice(0, 30);
  return <div className="card panel-card"><p className="fine-print">Fictional sample data from the demo engine.</p>
    <ol className="timeline">{items.map((a, i) => <li key={i}><span className="timeline-dot" aria-hidden="true"/><span className="timeline-body"><strong>{a.summary}</strong>
      <small>{a.client}{a.invoice_number ? ' · ' + a.invoice_number : ''} · {formatInstant(a.at, state.data.timezone)}</small></span></li>)}</ol></div>;
}

function ServiceStatus() {
  const [state, setState] = useState<'checking' | 'ok' | 'down'>('checking');
  const [checked, setChecked] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    getJson('/api/v1/health', (v): v is {status: 'ok'} => isObject(v) && v.status === 'ok', controller.signal)
      .then(() => setState('ok')).catch(() => { if (!controller.signal.aborted) setState('down'); })
      .finally(() => setChecked(new Date().toLocaleTimeString()));
    return () => controller.abort();
  }, []);
  return <div className="card panel-card" role="status">
    <dl className="facts">
      <div><dt>Vayad service</dt><dd className={state === 'ok' ? 'tone-positive' : state === 'down' ? 'tone-danger' : undefined}>{state === 'checking' ? 'Checking…' : state === 'ok' ? 'Operational · draft-only' : 'Unreachable'}</dd></div>
      <div><dt>Email sending</dt><dd>Off</dd></div><div><dt>Payments</dt><dd>Off</dd></div>
    </dl>
    {checked && <p className="fine-print">Checked at {checked}.</p>}
  </div>;
}

function Report() {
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

function Storage({owner}: {owner: string}) {
  const keys = deviceKeysFor(owner);
  const bytes = keys.reduce((n, k) => n + (localStorage.getItem(k)?.length ?? 0) * 2, 0);
  return <Info rows={[['Items stored', String(keys.length)], ['Approximate size', (bytes / 1024).toFixed(1) + ' KB'], ['Contents', 'Preferences and your unsaved invoice draft']]} note="The draft can include a client name, notes and line items. It is kept for your account only and removed when you sign out."/>;
}

function ClearData() {
  const [confirm, setConfirm] = useState(false);
  const [done, setDone] = useState(false);
  return <div className="card panel-card">
    <p>Removes every invoice draft and your display preferences from this device. Data saved to your private workspace is not affected.</p>
    <button type="button" className="button danger" onClick={() => setConfirm(true)}>Clear data on this device</button>
    <p role="status" className="field-hint">{done ? 'Local data cleared. Reload to start fresh.' : ''}</p>
    <Dialog open={confirm} onClose={() => setConfirm(false)} title="Clear local data?" size="sm" description="This can't be undone.">
      <div className="button-row stretch">
        <button type="button" className="button secondary" onClick={() => setConfirm(false)}>Cancel</button>
        <button type="button" className="button danger" onClick={() => { clearStoredDrafts(); resetPreferences(); setDone(true); setConfirm(false); }}>Clear</button>
      </div>
    </Dialog>
  </div>;
}

function Export({owner, onOpen}: {owner: string; onOpen: (route: Route) => void}) {
  function download() {
    const data: Record<string, unknown> = {};
    for (const key of deviceKeysFor(owner)) data[key] = localStorage.getItem(key);
    const url = URL.createObjectURL(new Blob([JSON.stringify({exported_at: new Date().toISOString(), data}, null, 2)], {type: 'application/json'}));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'vayad-device-export.json';
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <div className="card panel-card">
    <p>Export your draft and preferences stored on this device as JSON. Importing invoices and clients from other apps isn't available yet.</p>
    <div className="button-row"><button type="button" className="button secondary" onClick={download}>Export device data</button>
      <button type="button" className="button secondary" onClick={() => onOpen({view: 'invoice-editor'})}>Open draft</button></div>
  </div>;
}

function Licenses() {
  const items: ReadonlyArray<[string, string]> = [['React', 'MIT'], ['Supabase JS', 'MIT'], ['Lucide icons', 'ISC'], ['Geist & Geist Mono', 'SIL Open Font License 1.1'],
    ['FastAPI', 'MIT'], ['Pydantic', 'MIT'], ['ReportLab', 'BSD'], ['Segno', 'BSD'], ['PyJWT', 'MIT'], ['Vite', 'MIT']];
  return <ul className="card grouped">{items.map(([name, license]) => <li key={name} className="grouped-row"><span className="grouped-label">{name}</span><span className="grouped-note">{license}</span></li>)}</ul>;
}
