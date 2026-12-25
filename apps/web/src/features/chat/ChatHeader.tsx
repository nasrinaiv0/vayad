import {useEffect, useRef, useState, type ReactNode, type RefObject} from 'react';
import {FileText, History, LayoutGrid, Menu, MessageCircle, Palette, Sparkles, SquarePen, Trash2} from 'lucide-react';
import {EdgeBlur} from '../../components/ui/EdgeBlur';
import {PLAIN_GLASS, useGlass} from '../../components/ui/glass';
import {Glide} from '../../components/ui/Glide';
import {Icon, type IconType} from '../../components/ui/primitives';
import {useSheetDrag} from './useSheetDrag';

export interface MenuActions {
  onDesign: (() => void) | null; onInvoice: () => void; onTemplates: () => void; onDelete: (() => void) | null;
  /** Null where the service offers no AI help, so the menu never shows a switch that does nothing. */
  help: {on: boolean; set: (on: boolean) => void} | null;
}

/** Menu on the left; new chat and history on the right (owner direction). The middle names the chat and closes it. */
export function ChatHeader({title, history, sheet, measure, menu, onNew, onHistory, onClose}: {
  title: string; history: boolean; sheet: RefObject<HTMLElement | null>; measure: (element: HTMLElement | null) => void;
  menu: MenuActions; onNew: () => void; onHistory: () => void; onClose: () => void;
}) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const start = useGlass(PLAIN_GLASS);
  const end = useGlass(PLAIN_GLASS);
  const drag = useSheetDrag(sheet, onClose);
  const close = (focus = false) => { setOpen(false); if (focus) button.current?.focus(); };

  return <header className="chat-head" ref={measure}>
    <EdgeBlur/>
    <span className="chat-tools" ref={start}>
      <button ref={button} type="button" className="icon-button" aria-label="Menu" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(on => !on)}><Icon as={Menu} size={21}/></button>
      <Glide to="pointed"/>
    </span>
    <button type="button" className="chat-handle" onClick={onClose} {...drag}><i aria-hidden="true"/><span><span className="visually-hidden">Close chat: </span>{title}</span></button>
    <span className="chat-tools" ref={end}>
      <button type="button" className="icon-button" aria-label="New chat" onClick={onNew}><Icon as={SquarePen} size={20}/></button>
      <button type="button" className="icon-button" aria-label={history ? 'Back to chat' : 'Chat history'} onClick={onHistory}><Icon as={history ? MessageCircle : History} size={20}/></button>
      <Glide to="pointed"/>
    </span>
    {open && <ChatMenu actions={menu} onClose={close}/>}
  </header>;
}

function ChatMenu({actions, onClose}: {actions: MenuActions; onClose: (focus?: boolean) => void}) {
  const {onDesign, onInvoice, onTemplates, onDelete, help} = actions;
  const panel = useRef<HTMLDivElement | null>(null);
  const glass = useGlass({...PLAIN_GLASS, floating: true});
  const latest = useRef(onClose);
  latest.current = onClose;

  useEffect(() => {
    panel.current?.querySelector('button')?.focus();
    const onKey = (event: KeyboardEvent) => {
      const items = [...panel.current?.querySelectorAll('button') ?? []];
      const at = items.findIndex(item => item === document.activeElement);
      const to = {ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: items.length - 1}[event.key];
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); latest.current(true); }
      else if (event.key === 'Tab') latest.current();
      else if (to !== undefined) { event.preventDefault(); items[(to + items.length) % items.length]?.focus(); }
    };
    const onPress = (event: PointerEvent) => {
      if (event.target instanceof Element && !event.target.closest('.chat-menu, [aria-haspopup="menu"]')) latest.current();
    };
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onPress);
    return () => { document.removeEventListener('keydown', onKey, true); document.removeEventListener('pointerdown', onPress); };
  }, []);

  const item = (label: string, icon: IconType, act: () => void, extra?: ReactNode, danger = false) =>
    <button type="button" role="menuitem" className={danger ? 'danger' : undefined} onClick={() => { onClose(); act(); }}><Icon as={icon} size={19}/>{label}{extra}</button>;
  return <div className="chat-menu" role="menu" aria-label="Menu" ref={element => { panel.current = element; glass(element); }}>
    {onDesign && item('Design a template', Palette, onDesign)}
    {item('New invoice', FileText, onInvoice)}
    {item('Browse templates', LayoutGrid, onTemplates)}
    {help && <button type="button" role="menuitemcheckbox" aria-checked={help.on} onClick={() => help.set(!help.on)}>
      <Icon as={Sparkles} size={19}/>AI help<span className="toggle-look" data-on={help.on} aria-hidden="true"/></button>}
    {onDelete && item('Delete this chat', Trash2, onDelete, undefined, true)}
    <Glide to="pointed"/>
  </div>;
}
