import {memo, useState, type CSSProperties, type ReactNode} from 'react';
import {CardsSoft, FlowSoft, HomeSoft, PeopleSoft, StackSoft} from '../components/ui/SoftIcons';
import {TABS, type Tab} from '../lib/router';
import {useDockLens} from './useDockLens';
import {useDockScrub} from './useDockScrub';

const ICONS: Record<Tab, () => ReactNode> = {
  Home: () => <HomeSoft size={26}/>, Invoices: () => <CardsSoft size={26}/>, Templates: () => <StackSoft size={26}/>, Automation: () => <FlowSoft size={26}/>, Clients: () => <PeopleSoft size={26}/>,
};

export const Dock = memo(function Dock({active, onSelect}: {active: Tab; onSelect: (tab: Tab) => void}) {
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
});
