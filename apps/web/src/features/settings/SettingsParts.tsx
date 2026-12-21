import {requiresSubscription, useSubscription} from '../../lib/entitlement';
import type {ReactNode} from 'react';
import {Badge, Icon, Segmented, Toggle, type IconType} from '../../components/ui/primitives';
import type {Route} from '../../lib/router';
import {PANEL_TITLE, policies} from './settingsCatalog';

/** Which store a setting lives in, so people know whether it follows them to another device. */
export type Scope = 'device' | 'account' | 'workspace';
const SCOPE_LABEL: Record<Scope, string> = {device: 'This device', account: 'Your account', workspace: 'Business workspace'};

export function ScopeBadge({scope}: {scope: Scope}) {
  return <span className="scope-badge" data-scope={scope}>{SCOPE_LABEL[scope]}</span>;
}

/** A labelled single choice: visible title, the options, then what the choice affects. */
export function Choice<T extends string>({label, value, onChange, options, note, scope = 'device', id}: {
  label: string; value: T; onChange: (v: T) => void; options: ReadonlyArray<{value: T; label: string}>; note: string; scope?: Scope; id?: string;
}) {
  const titleId = 'choice-' + label.toLowerCase().replace(/[^a-z]+/g, '-');
  return <section className="card panel-card choice-card" aria-labelledby={titleId} {...(id ? {id} : {})}>
    <div className="choice-head"><h2 className="choice-title" id={titleId}>{label}</h2><ScopeBadge scope={scope}/></div>
    <Segmented label={label} value={value} onChange={onChange} options={options}/><p className="fine-print">{note}</p></section>;
}

export function Info({rows, note}: {rows: ReadonlyArray<readonly [string, string]>; note?: string}) {
  return <div className="card panel-card"><dl className="facts">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>{note && <p className="fine-print">{note}</p>}</div>;
}

/** A titled block inside a consolidated page. `anchor` lets legacy deep links land on it. */
export function Block({anchor, title, scope, children}: {anchor: string; title: string; scope?: Scope; children: ReactNode}) {
  // A grouped page can be available while one of its legacy panels needs a plan.
  const paid = useSubscription();
  if (!paid && requiresSubscription(anchor)) return null;
  return <section className="settings-block" id={'sec-' + anchor} aria-labelledby={'sec-title-' + anchor}>
    <div className="choice-head"><h2 id={'sec-title-' + anchor} tabIndex={-1}>{title}</h2>{scope && <ScopeBadge scope={scope}/>}</div>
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
    <Badge>Unavailable</Badge>
  </li>;
}

export function LinkRow({icon, title, sub, onClick}: {icon: IconType; title: string; sub?: string; onClick: () => void}) {
  return <li className="grouped-row-wrap"><button type="button" className="grouped-row" onClick={onClick}>
    <span className="grouped-icon"><Icon as={icon} size={19}/></span>
    <span className="grouped-label">{title}{sub && <small>{sub}</small>}</span>
  </button></li>;
}

export function PolicyLinks({onOpen}: {onOpen: (route: Route) => void}) {
  return <nav className="policy-links" aria-label="Legal">
    {policies.map(section => <button type="button" key={section}
      onClick={() => onOpen({view:'settings', section})}>{PANEL_TITLE[section]}</button>)}
  </nav>;
}
