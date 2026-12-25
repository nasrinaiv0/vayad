import {useRef, useState} from 'react';
import {Glide} from '../../components/ui/Glide';
import {Icon, type IconType} from '../../components/ui/primitives';
import {useMenu} from './useMenu';

export interface MenuItem { label: string; icon: IconType; act: () => void; danger?: boolean; /** Shown as a switch, which keeps the menu open. */ on?: boolean }

/** A button that opens a short menu. Used by the chat's header, by each saved chat and by each AI answer.
 *  Focus goes back to it before the choice is carried out, so a dialog opened from here returns there too. */
export function MenuButton({label, icon, size = 20, items, className = ''}: {
  label: string; icon: IconType; size?: number; items: readonly MenuItem[]; className?: string;
}) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const close = (refocus: boolean) => { setOpen(false); if (refocus) button.current?.focus(); };
  return <>
    <button ref={button} type="button" className="icon-button" aria-label={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(on => !on)}>
      <Icon as={icon} size={size}/></button>
    {open && <OpenMenu label={label} items={items} className={className} onClose={close}/>}
  </>;
}

function OpenMenu({label, items, className, onClose}: {label: string; items: readonly MenuItem[]; className: string; onClose: (refocus: boolean) => void}) {
  const menu = useMenu(onClose);
  return <div className={('small-menu ' + className).trim()} role="menu" aria-label={label} ref={menu}>
    {items.map(({label: name, icon, act, danger, on}) => <button key={name} type="button" className={danger ? 'danger' : undefined}
      role={on === undefined ? 'menuitem' : 'menuitemcheckbox'} aria-checked={on} onClick={() => { if (on === undefined) onClose(true); act(); }}>
      <Icon as={icon} size={19}/>{name}{on !== undefined && <span className="toggle-look" data-on={on} aria-hidden="true"/>}</button>)}
    <Glide to="pointed"/>
  </div>;
}
