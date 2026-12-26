import {memo, useRef, useState, type ReactNode} from 'react';
import {FileText, LayoutGrid, Palette, UserPlus, Users} from 'lucide-react';
import {AriesGlyph} from '../components/ui/AriesBotIcon';
import {DispatchMark} from '../components/ui/DispatchMark';
import {Glide} from '../components/ui/Glide';
import {Icon} from '../components/ui/primitives';
import {PLAIN_GLASS, useGlass} from '../components/ui/glass';
import {PlusSoft} from '../components/ui/SoftIcons';
import {useMenu} from '../components/ui/useMenu';
import {useMessageField} from '../components/ui/useMessageField';

export type QuickAction = 'invoice' | 'client' | 'templates' | 'design';

/** The message bar on every main page, with a small menu for starting something new. */
export const Composer = memo(function Composer({demoActive, canDesign, onSubmit, onQuick}: {
  demoActive: boolean; canDesign: boolean; onSubmit: (prompt: string) => void; onQuick: (action: QuickAction) => void;
}) {
  const {value, empty, submit, field} = useMessageField(onSubmit);
  const [focused, setFocused] = useState(false);
  const [touched, setTouched] = useState(false);
  const [menu, setMenu] = useState(false);
  const plus = useRef<HTMLButtonElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  // The composer and its menu float over the page, so they are glass too.
  const bar = useGlass(PLAIN_GLASS);
  const expanded = focused || value.length > 0;

  // Only the text field expands the composer; buttons never trigger a layout change mid-tap.
  return <div className="composer-wrap" ref={wrap}
    onFocus={event => { if (event.target instanceof HTMLTextAreaElement) { setFocused(true); setTouched(true); } }}
    onBlur={event => {
      if (event.relatedTarget instanceof Node && wrap.current?.contains(event.relatedTarget)) return;
      setFocused(false);
    }}>
    {menu && <QuickMenu demoActive={demoActive} canDesign={canDesign}
      onPick={action => { setMenu(false); onQuick(action); }}
      onClose={refocus => { setMenu(false); if (refocus) plus.current?.focus(); }}/>}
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
});

function QuickMenu({demoActive, canDesign, onPick, onClose}: {
  demoActive: boolean; canDesign: boolean; onPick: (action: QuickAction) => void; onClose: (refocus: boolean) => void;
}) {
  const menu = useMenu(onClose);
  const glass = useGlass({...PLAIN_GLASS, floating: true});
  const item = (label: string, icon: typeof FileText, action: QuickAction): ReactNode =>
    <button type="button" role="menuitem" onClick={() => onPick(action)}><span className="quick-icon"><Icon as={icon} size={18}/></span>{label}</button>;
  return <div className="quick-menu" role="menu" aria-label="Create" ref={element => { menu.current = element; glass(element); }}>
    {item('New invoice', FileText, 'invoice')}
    {canDesign && item('Design a template', Palette, 'design')}
    {demoActive ? item('Find a client', Users, 'client') : item('Add client', UserPlus, 'client')}
    {item('Browse templates', LayoutGrid, 'templates')}
    <Glide to="pointed"/>
  </div>;
}
