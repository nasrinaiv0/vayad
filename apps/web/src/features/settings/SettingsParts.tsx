import {useId, type ReactNode} from 'react';
import {ChevronRight, Cloud, Smartphone, Users} from 'lucide-react';
import {Badge, Icon, Segmented, Toggle, type IconType} from '../../components/ui/primitives';
import {useSubscription} from '../../lib/entitlement';
import {needsPlan} from './settingsCatalog';

/** Which store a page writes to, so people know whether a choice follows them to another device. */
export type Scope = 'device' | 'account' | 'workspace';
const SCOPE: Record<Scope, {icon: IconType; text: string}> = {
  device: {icon: Smartphone, text: 'Saved on this device'},
  account: {icon: Cloud, text: 'Saved to your account'},
  workspace: {icon: Users, text: 'Shared with your business workspace'},
};

/** Said once, at the top of a page. */
export function ScopeNote({scope}: {scope: Scope}) {
  return <p className="scope-note"><Icon as={SCOPE[scope].icon} size={15}/>{SCOPE[scope].text}</p>;
}

/** A labelled single choice: visible title, the options, then what the choice affects. */
export function Choice<T extends string>({label, value, onChange, options, note}: {
  label: string; value: T; onChange: (v: T) => void; options: ReadonlyArray<{value: T; label: string}>; note: string;
}) {
  const titleId = useId();
  return <section className="card panel-card choice-card" aria-labelledby={titleId}>
    <h3 className="choice-title" id={titleId}>{label}</h3>
    <Segmented label={label} value={value} onChange={onChange} options={options}/><p className="fine-print">{note}</p></section>;
}

export function Info({rows, note}: {rows: ReadonlyArray<readonly [string, string]>; note?: string}) {
  return <div className="card panel-card"><dl className="facts">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>{note && <p className="fine-print">{note}</p>}</div>;
}

/** A titled block inside a page. `anchor` lets old links and search results land on it. */
export function Block({anchor, title, children}: {anchor: string; title: string; children: ReactNode}) {
  // A page can be open to everyone while one of its blocks belongs to a plan.
  const paid = useSubscription();
  if (!paid && needsPlan(anchor)) return null;
  return <section className="settings-block" id={'sec-' + anchor} aria-labelledby={'sec-title-' + anchor}>
    <h2 id={'sec-title-' + anchor} tabIndex={-1}>{title}</h2>
    {children}
  </section>;
}

/** One row inside a grouped card: icon, label, helper text and a trailing control. */
export function ToggleRow({icon, title, sub, checked, onChange, disabled = false}: {
  icon: IconType; title: string; sub: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean;
}) {
  return <li className="grouped-row">
    <span className="grouped-icon"><Icon as={icon} size={19}/></span>
    <span className="grouped-label">{title}<small>{sub}</small></span>
    <Toggle label={title} description={sub} checked={checked} disabled={disabled} onChange={onChange}/>
  </li>;
}

export function UnavailableRow({icon, title, sub}: {icon: IconType; title: string; sub: string}) {
  return <li className="grouped-row muted">
    <span className="grouped-icon"><Icon as={icon} size={19}/></span>
    <span className="grouped-label">{title}<small>{sub}</small></span>
    <Badge>Not available yet</Badge>
  </li>;
}

/** One row that opens something. The label is its name; the line below describes it and says the current value. */
export function LinkRow({icon, title, sub, onClick, id, danger = false, leads = true}: {
  icon: IconType; title: string; sub?: string | undefined; onClick: () => void; id?: string; danger?: boolean;
  /** Whether the row opens a page. A row that acts in place has no arrow. */
  leads?: boolean;
}) {
  const titleId = useId();
  const subId = useId();
  return <li className="grouped-row-wrap"><button type="button" data-setting={id} className={'grouped-row' + (danger ? ' danger' : '')}
    aria-labelledby={titleId} aria-describedby={sub ? subId : undefined} onClick={onClick}>
    <span className="grouped-icon"><Icon as={icon} size={19}/></span>
    <span className="grouped-label"><span id={titleId}>{title}</span>{sub && <small id={subId}>{sub}</small>}</span>
    {leads && <span className="row-chevron" aria-hidden="true"><Icon as={ChevronRight} size={17}/></span>}
  </button></li>;
}
