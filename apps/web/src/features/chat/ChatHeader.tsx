import type {RefObject} from 'react';
import {History, Menu, PanelLeft, SquarePen, X} from 'lucide-react';
import {EdgeBlur} from '../../components/ui/EdgeBlur';
import {PLAIN_GLASS, useGlass} from '../../components/ui/glass';
import {Glide} from '../../components/ui/Glide';
import {Icon} from '../../components/ui/primitives';
import {MenuButton, type MenuItem} from '../../components/ui/MenuButton';
import {useSheetDrag} from './useSheetDrag';

/** Menu and Close on the left, new chat and history on the right (owner direction). The middle names the chat; on a phone it also drags the sheet down. */
export function ChatHeader({title, wide, listed, sheet, measure, menu, onNew, onHistory, onClose}: {
  title: string; wide: boolean; listed: boolean; sheet: RefObject<HTMLElement | null>; measure: (element: HTMLElement | null) => void;
  menu: readonly MenuItem[]; onNew: () => void; onHistory: () => void; onClose: () => void;
}) {
  const start = useGlass(PLAIN_GLASS);
  const end = useGlass(PLAIN_GLASS);
  const drag = useSheetDrag(sheet, onClose);
  return <header className="chat-head" ref={measure}>
    <EdgeBlur/>
    <span className="chat-tools" ref={start}>
      <MenuButton label="Menu" icon={Menu} size={21} items={menu}/>
      <button type="button" className="icon-button" aria-label="Close chat" onClick={onClose}><Icon as={X} size={21}/></button>
      <Glide to="pointed"/>
    </span>
    <div className="chat-handle" {...(wide ? {} : drag)}><i aria-hidden="true"/><h2>{title}</h2></div>
    <span className="chat-tools" ref={end}>
      <button type="button" className="icon-button" aria-label="New chat" onClick={onNew}><Icon as={SquarePen} size={20}/></button>
      <button type="button" className="icon-button" aria-label="Chat history" aria-expanded={wide ? listed : undefined} onClick={onHistory}><Icon as={wide ? PanelLeft : History} size={20}/></button>
      <Glide to="pointed"/>
    </span>
  </header>;
}
