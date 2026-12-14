import {BrandMark} from '../components/ui/BrandMark';
import {DispatchMark} from '../components/ui/DispatchMark';
import {useEffect, useRef, useState, type CSSProperties, type FormEvent, type KeyboardEvent, type ReactNode} from 'react';
import {FileText, LayoutGrid, Search, Settings, UserPlus, Users} from 'lucide-react';
import {Icon} from '../components/ui/primitives';
import {AriesGlyph} from '../components/ui/AriesBotIcon';
import {FlowSoft, CardsSoft, HomeSoft, PeopleSoft, PlusSoft, StackSoft} from '../components/ui/SoftIcons';
import {avatarHue, initials} from '../lib/format';
import {TABS, type Tab} from '../lib/router';

export interface Identity {
  title: string;
  subtitle: string;
  brand: boolean;
  synced: boolean;
}

export function Header({identity, onAccount, onSearch, onSettings}: {identity: Identity; onAccount: () => void; onSearch: () => void; onSettings: () => void}) {
  return <header className="app-header">
    <button type="button" className="profile" onClick={onAccount} aria-haspopup="dialog" aria-label={`${identity.title}, ${identity.subtitle}. Switch account`}>
      <span className={identity.brand ? 'profile-avatar brand' : 'profile-avatar'} aria-hidden="true" style={{'--hue': avatarHue(identity.title)} as CSSProperties}>
        {identity.brand ? <BrandMark size={34}/> : <span>{initials(identity.title)}</span>}
      </span>
      {identity.synced && <span className="profile-dot" aria-hidden="true"/>}
    </button>
    <div className="header-actions">
      <button type="button" className="icon-button soft" aria-label="Search" aria-haspopup="dialog" onClick={onSearch}><Icon as={Search} size={22}/></button>
      <button type="button" className="icon-button soft" aria-label="Settings" onClick={onSettings}><Icon as={Settings} size={22}/></button>
    </div>
  </header>;
}

export type QuickAction = 'invoice' | 'client' | 'templates';

export function Composer({demoActive, onSubmit, onQuick}: {demoActive: boolean; onSubmit: (prompt: string) => void; onQuick: (action: QuickAction) => void}) {
  const [value, setValue] = useState('');
  const [focused, setFocused] = useState(false);
  const [touched, setTouched] = useState(false);
  const [menu, setMenu] = useState(false);
  const plus = useRef<HTMLButtonElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const empty = value.trim().length === 0;
  const expanded = focused || value.length > 0;

  useEffect(() => {
    if (!menu) return undefined;
    const close = (event: Event) => {
      if (event instanceof KeyboardEvent && event.key !== 'Escape') return;
      if (event instanceof PointerEvent && event.target instanceof Element && event.target.closest('.quick-menu, .composer-plus')) return;
      setMenu(false);
      if (event instanceof KeyboardEvent) plus.current?.focus();
    };
    document.addEventListener('keydown', close);
    document.addEventListener('pointerdown', close);
    return () => { document.removeEventListener('keydown', close); document.removeEventListener('pointerdown', close); };
  }, [menu]);

  function submit(event?: FormEvent) {
    event?.preventDefault();
    if (empty) return;
    onSubmit(value.trim().slice(0, 500));
    setValue('');
  }
  function quick(action: QuickAction) {
    setMenu(false);
    onQuick(action);
  }
  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit();
    }
  }
  const item = (label: string, icon: typeof FileText, action: QuickAction): ReactNode =>
    <button type="button" role="menuitem" onClick={() => quick(action)}><span className="quick-icon"><Icon as={icon} size={18}/></span>{label}</button>;

  // Only the text field expands the composer; buttons never trigger a layout change mid-tap.
  return <div className="composer-wrap" ref={wrap}
    onFocus={event => { if (event.target instanceof HTMLTextAreaElement) { setFocused(true); setTouched(true); } }}
    onBlur={event => {
      if (event.relatedTarget instanceof Node && wrap.current?.contains(event.relatedTarget)) return;
      setFocused(false);
    }}>
    {menu && <div className="quick-menu" role="menu" aria-label="Create">
      {item('New invoice', FileText, 'invoice')}
      {demoActive ? item('Find a client', Users, 'client') : item('Add client', UserPlus, 'client')}
      {item('Browse templates', LayoutGrid, 'templates')}
    </div>}
    <form className={'composer' + (expanded ? ' expanded' : touched ? ' settled' : '')} onSubmit={submit} aria-label="Assistant">
      <label className="visually-hidden" htmlFor="composer-input">Ask AI or create an invoice</label>
      <textarea id="composer-input" className="composer-field" rows={1} value={value} onChange={event => setValue(event.target.value)} onKeyDown={onKeyDown}
        placeholder="Ask Aries…" maxLength={500} autoComplete="off" enterKeyHint="send" spellCheck/>
      <button ref={plus} type="button" className="composer-plus" aria-label="Create" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu(open => !open)}>
        <PlusSoft/>
      </button>
      <span className="composer-mode" aria-hidden={!expanded}><Icon as={AriesGlyph} size={20}/>Assistant <b>Offline</b></span>
      {!empty && <button type="submit" className="composer-round composer-send" aria-label="Send"><DispatchMark mode="plane"/></button>}
    </form>
  </div>;
}

const ICONS: Record<Tab, () => ReactNode> = {
  Home: () => <HomeSoft size={26}/>, Invoices: () => <CardsSoft size={26}/>, Templates: () => <StackSoft size={26}/>, Automation: () => <FlowSoft size={26}/>, Clients: () => <PeopleSoft size={26}/>,
};

/** Displacement strength for the active pill's lens. Kept to roughly a fifth of a full glass lens
 * (owner direction: felt, not obvious); scaled again by the browser's own blur. */
const REFRACTION_SCALE = 5;

/** Chromium alone renders SVG filters inside backdrop-filter; elsewhere the pill keeps its CSS glass. */
const refractionSupported = typeof navigator !== 'undefined' && 'userAgentData' in navigator
  && typeof CSS !== 'undefined' && CSS.supports('backdrop-filter', 'url(#a) blur(1px)');

export function Dock({active, onSelect}: {active: Tab; onSelect: (tab: Tab) => void}) {
  // Tapping the current destination again replays only its glyph, keeping the button focused.
  const [replay, setReplay] = useState(0);
  return <nav className={'dock' + (refractionSupported ? ' refracts' : '')} aria-label="Primary" style={{'--index': TABS.indexOf(active), '--tabs': TABS.length} as CSSProperties}>
    {refractionSupported && <svg className="dock-lens" aria-hidden="true" focusable="false" width="0" height="0">
      {/* Procedural noise only (no image URL, so the production CSP is untouched): a soft, low-frequency
          field that bends what shows through the pill by a few pixels. */}
      <filter id="dock-refraction" x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
        <feTurbulence type="fractalNoise" baseFrequency="0.018 0.03" numOctaves="1" seed="4" result="field"/>
        <feDisplacementMap in="SourceGraphic" in2="field" scale={REFRACTION_SCALE} xChannelSelector="R" yChannelSelector="G"/>
      </filter>
    </svg>}
    <span className="dock-thumb" aria-hidden="true"/>
    {TABS.map(tab => <button type="button" key={tab} aria-label={tab} title={tab} aria-current={active === tab ? 'page' : undefined} onClick={() => {
        if (active === tab) setReplay(value => value + 1);
        onSelect(tab);
      }}>
      <span className="dock-icon" key={active === tab ? replay : 0}>{ICONS[tab]()}</span>
    </button>)}
  </nav>;
}
