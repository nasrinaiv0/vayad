import {BrandMark} from '../components/ui/BrandMark';
import {DispatchMark} from '../components/ui/DispatchMark';
import {useEffect, useRef, useState, type CSSProperties, type ReactNode, type Ref} from 'react';
import {FileText, LayoutGrid, Palette, UserPlus, Users} from 'lucide-react';
import {EdgeBlur} from '../components/ui/EdgeBlur';
import {Glide} from '../components/ui/Glide';
import {Icon} from '../components/ui/primitives';
import {PLAIN_GLASS, useGlass} from '../components/ui/glass';
import {useMessageField} from '../components/ui/useMessageField';
import {useDockScrub} from './useDockScrub';
import {useDockLens} from './useDockLens';
import {AriesGlyph} from '../components/ui/AriesBotIcon';
import {BellSoft, FlowSoft, CardsSoft, HomeSoft, PeopleSoft, PlusSoft, SearchSoft, SettingsSoft, StackSoft} from '../components/ui/SoftIcons';
import {avatarHue, initials} from '../lib/format';
import {TABS, type Tab} from '../lib/router';

export interface Identity {
  title: string;
  subtitle: string;
  brand: boolean;
  synced: boolean;
}

export function Header({identity, news, onAccount, onSearch, onNotifications, onSettings, measure}: {
  identity: Identity; onAccount: () => void;
  /** Pages scroll beneath the header, so the app reserves its live height. */
  measure: Ref<HTMLElement>;
  /** Notifications that this account hasn't seen on this device. */
  news: number;
  onSearch: () => void; onNotifications: () => void; onSettings: () => void;
}) {
  const label = identity.title.includes('@') || identity.title.length > 20 ? 'Vayad' : identity.title;
  return <header className="app-header" ref={measure}>
    <EdgeBlur/>
    <button type="button" className="profile" onClick={onAccount} aria-haspopup="dialog"
      aria-label={`${identity.title}, ${identity.subtitle}. Switch account`}>
      <span className={identity.brand ? 'profile-avatar brand' : 'profile-avatar'} aria-hidden="true" style={{'--hue': avatarHue(identity.title)} as CSSProperties}>
        {identity.brand ? <BrandMark size={34}/> : <span>{initials(identity.title)}</span>}
        {identity.synced && <span className="profile-dot"/>}
      </span>
      <span className="profile-label"><strong>{label}</strong><small>{identity.subtitle}</small></span>
    </button>
    <div className="header-actions">
      <button type="button" className="icon-button header-search" aria-label="Search" aria-keyshortcuts="Control+k Meta+k"
        aria-haspopup="dialog" onClick={onSearch}><SearchSoft/></button>
      <button type="button" className="icon-button header-bell" aria-label={news > 0 ? `Notifications, ${news} new` : 'Notifications'}
        data-news={news > 0} aria-haspopup="dialog" onClick={onNotifications}><BellSoft/></button>
      <button type="button" className="icon-button header-settings" aria-label="Settings" onClick={onSettings}><SettingsSoft size={23}/></button>
      <Glide to="pointed"/>
    </div>
  </header>;
}

export type QuickAction = 'invoice' | 'client' | 'templates' | 'design';

export function Composer({demoActive, canDesign, onSubmit, onQuick}: {demoActive: boolean; canDesign: boolean; onSubmit: (prompt: string) => void; onQuick: (action: QuickAction) => void}) {
  const {value, empty, submit, field} = useMessageField(onSubmit);
  const [focused, setFocused] = useState(false);
  const [touched, setTouched] = useState(false);
  const [menu, setMenu] = useState(false);
  const plus = useRef<HTMLButtonElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  // The composer and its menu float over the page, so they are glass too.
  const bar = useGlass(PLAIN_GLASS);
  const sheet = useGlass({...PLAIN_GLASS, floating: true});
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

  function quick(action: QuickAction) {
    setMenu(false);
    onQuick(action);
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
    {menu && <div className="quick-menu" role="menu" aria-label="Create" ref={sheet}>
      {item('New invoice', FileText, 'invoice')}
      {canDesign && item('Design a template', Palette, 'design')}
      {demoActive ? item('Find a client', Users, 'client') : item('Add client', UserPlus, 'client')}
      {item('Browse templates', LayoutGrid, 'templates')}
      <Glide to="pointed"/>
    </div>}
    <form ref={bar} className={'composer' + (expanded ? ' expanded' : touched ? ' settled' : '')} onSubmit={submit} aria-label="Assistant">
      <label className="visually-hidden" htmlFor="composer-input">Ask AI or create an invoice</label>
      <textarea id="composer-input" className="composer-field" {...field} placeholder="Ask Aries…"/>
      <button ref={plus} type="button" className="composer-plus" aria-label="Create" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu(open => !open)}>
        <PlusSoft/>
      </button>
      <span className="composer-mode" aria-hidden={!expanded}><Icon as={AriesGlyph} size={20}/>Assistant <b>{canDesign ? 'Ready' : 'Offline'}</b></span>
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
  // At rest the dock is ordinary elements. A press lifts a glass lens that magnifies the icon under the finger.
  const lens = useDockLens(TABS.indexOf(active));
  // Press and slide: the pill grows, follows the finger and selects the tab it is released over.
  const {preview, onPointerDown, onClickCapture} = useDockScrub(TABS.length, index => {
    const tab = TABS[index];
    if (!tab) return;
    if (tab === active) setReplay(value => value + 1);
    onSelect(tab);
  }, lens);
  return <nav className="dock" aria-label="Primary" onPointerDown={onPointerDown} onClickCapture={onClickCapture}
    style={{'--index': TABS.indexOf(active), '--tabs': TABS.length} as CSSProperties}>
    <span className="dock-thumb" aria-hidden="true"><span className="dock-pill"/></span>
    {TABS.map((tab, index) => <button type="button" key={tab} aria-label={tab} title={tab} aria-current={active === tab ? 'page' : undefined}
      className={preview === index ? 'is-preview' : undefined} onClick={() => {
        if (active === tab) setReplay(value => value + 1);
        onSelect(tab);
      }}>
      <span className="dock-icon" data-lg-ignore="" key={active === tab ? replay : 0}>{ICONS[tab]()}</span>
    </button>)}
    <span className="dock-lens" aria-hidden="true" ref={lens.ref}>{TABS.map(tab => <span key={tab}>{ICONS[tab]()}</span>)}</span>
  </nav>;
}
