import {BrandMark} from '../components/ui/BrandMark';
import {DispatchMark} from '../components/ui/DispatchMark';
import {useEffect, useRef, useState, type CSSProperties, type FormEvent, type KeyboardEvent, type ReactNode} from 'react';
import {FileText, LayoutGrid, Search, Settings, UserPlus, Users} from 'lucide-react';
import {Icon} from '../components/ui/primitives';
import {useLiquidGlass} from '../components/ui/LiquidGlass';
import {useDockScrub} from './useDockScrub';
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

export function Header({identity, local, onAccount, onSignIn, onSearch, onSettings}: {
  identity: Identity; local: boolean; onAccount: () => void; onSignIn: () => void;
  onSearch: () => void; onSettings: () => void;
}) {
  const label = identity.title.includes('@') || identity.title.length > 20 ? 'Vayad' : identity.title;
  return <header className="app-header" data-local={local}>
    <button type="button" className="profile" onClick={onAccount} aria-haspopup={local ? undefined : 'dialog'}
      aria-label={local ? 'Vayad home' : `${identity.title}, ${identity.subtitle}. Switch account`}>
      <span className={identity.brand ? 'profile-avatar brand' : 'profile-avatar'} aria-hidden="true" style={{'--hue': avatarHue(identity.title)} as CSSProperties}>
        {identity.brand ? <BrandMark size={34}/> : <span>{initials(identity.title)}</span>}
        {identity.synced && <span className="profile-dot"/>}
      </span>
      <span className="profile-label"><strong>{label}</strong><small>{identity.subtitle}</small></span>
    </button>
    <div className="header-actions">
      <button type="button" className="icon-button soft header-search" aria-label="Search" aria-keyshortcuts="Control+k Meta+k"
        aria-haspopup="dialog" onClick={onSearch}><Icon as={Search} size={20}/><span>Search</span>
        <kbd aria-hidden="true">{/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl'} K</kbd>
      </button>
      <button type="button" className="icon-button soft header-settings" aria-label="Settings" onClick={onSettings}>
        <Icon as={Settings} size={21}/><span>Settings</span>
      </button>
      {local && <button type="button" className="header-signin" onClick={onSignIn}>Sign in</button>}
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
  // The composer and its menu float over the page, so they are lenses too (owner direction: no rim).
  const [field, fieldLens] = useLiquidGlass(24);
  const [sheet, sheetLens] = useLiquidGlass(22);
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
    {fieldLens}{sheetLens}
    {menu && <div className="quick-menu" role="menu" aria-label="Create" ref={sheet}>
      {item('New invoice', FileText, 'invoice')}
      {demoActive ? item('Find a client', Users, 'client') : item('Add client', UserPlus, 'client')}
      {item('Browse templates', LayoutGrid, 'templates')}
    </div>}
    <form ref={field} className={'composer' + (expanded ? ' expanded' : touched ? ' settled' : '')} onSubmit={submit} aria-label="Assistant">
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

export function Dock({active, onSelect}: {active: Tab; onSelect: (tab: Tab) => void}) {
  // Tapping the current destination again replays only its glyph, keeping the button focused.
  const [replay, setReplay] = useState(0);
  // The active pill is a real lens over whatever scrolls beneath the dock (owner direction: no rim).
  const [pill, lens] = useLiquidGlass(999);
  // Press and slide: the pill grows, follows the finger and selects the tab it is released over.
  const {preview, onPointerDown, onClickCapture} = useDockScrub(TABS.length, index => {
    const tab = TABS[index];
    if (!tab) return;
    if (tab === active) setReplay(value => value + 1);
    onSelect(tab);
  });
  return <nav className="dock" aria-label="Primary" onPointerDown={onPointerDown} onClickCapture={onClickCapture}
    style={{'--index': TABS.indexOf(active), '--tabs': TABS.length} as CSSProperties}>
    {lens}
    <span className="dock-thumb" aria-hidden="true"><span className="dock-pill" ref={pill}/></span>
    {TABS.map((tab, index) => <button type="button" key={tab} aria-label={tab} title={tab} aria-current={active === tab ? 'page' : undefined}
      className={preview === index ? 'is-preview' : undefined} onClick={() => {
        if (active === tab) setReplay(value => value + 1);
        onSelect(tab);
      }}>
      <span className="dock-icon" key={active === tab ? replay : 0}>{ICONS[tab]()}</span>
    </button>)}
  </nav>;
}
