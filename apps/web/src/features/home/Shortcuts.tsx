import type {CSSProperties} from 'react';
import {ChevronRight, LayoutGrid, Palette, Users} from 'lucide-react';
import {Icon, type IconType} from '../../components/ui/primitives';
import type {Route} from '../../lib/router';

export interface Shortcut {icon: IconType; title: string; detail: string; route: Route}

export const SET_UP: Shortcut = {icon: Palette, title: 'Set up your business', detail: 'Add your business details and choose a design', route: {view: 'welcome'}};
export const FROM_CLIENT: Shortcut = {icon: Users, title: 'Invoice a client', detail: 'Choose who it is for and start writing', route: {view: 'clients'}};
export const FROM_DESIGN: Shortcut = {icon: LayoutGrid, title: 'Explore templates', detail: 'Start an invoice with a saved design', route: {view: 'templates'}};

/** The next steps that the cards above don't offer. Compare plans has no arrow (owner direction). */
export function Shortcuts({title, items, onOpen}: {title: string; items: readonly Shortcut[]; onOpen: (route: Route) => void}) {
  return <section className="quick-start" aria-labelledby="quick-start-title">
    <h2 id="quick-start-title" className="block-title">{title}</h2>
    <ul className="card grouped quick-start-list">{items.map((item, i) => <li key={item.title} style={{'--i': i} as CSSProperties}>
      <button type="button" className="quick-start-row" onClick={() => onOpen(item.route)}>
        <span className="quick-start-icon"><Icon as={item.icon} size={20}/></span>
        <span className="row-main"><strong>{item.title}</strong><small>{item.detail}</small></span>
        {item.route.view !== 'premium' && <Icon as={ChevronRight} size={16}/>}
      </button>
    </li>)}</ul>
  </section>;
}
