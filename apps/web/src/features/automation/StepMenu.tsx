import {useId, useRef, useState, type KeyboardEvent} from 'react';
import {ArrowDown, ArrowUp, Copy, Ellipsis, Trash} from 'lucide-react';
import {Icon} from '../../components/ui/primitives';

export type StepCommand = 'earlier' | 'later' | 'copy' | 'remove';
const COMMANDS = [
  {value: 'earlier', label: 'Move earlier', icon: ArrowUp}, {value: 'later', label: 'Move later', icon: ArrowDown},
  {value: 'copy', label: 'Copy', icon: Copy}, {value: 'remove', label: 'Remove', icon: Trash},
] as const;

/** The "…" of one step. It opens in the page, not over it, so nothing is cut off in a small sheet. */
export function StepMenu({name, first, last, onCommand}: {name: string; first: boolean; last: boolean; onCommand: (command: StepCommand) => void}) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();
  const keys = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault(); event.stopPropagation(); // Only the menu closes, not the sheet around it.
      setOpen(false);
      button.current?.focus();
      return;
    }
    const by = event.key === 'ArrowDown' || event.key === 'ArrowRight' ? 1 : event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? -1 : 0;
    if (!by) return;
    event.preventDefault();
    const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
    items[(items.findIndex(item => item === document.activeElement) + by + items.length) % items.length]?.focus();
  };
  return <>
    <button ref={button} type="button" className="icon-button step-more" aria-label={'More actions for ' + name} aria-haspopup="menu" aria-expanded={open}
      aria-controls={open ? id : undefined} onClick={() => setOpen(!open)}><Icon as={Ellipsis} size={20}/></button>
    {open && <div className="step-menu" role="menu" id={id} aria-label={'Actions for ' + name} onKeyDown={keys}>
      {COMMANDS.map(({value, label, icon}, i) => <button key={value} type="button" role="menuitem" autoFocus={i === (first ? 1 : 0)}
        disabled={value === 'earlier' && first || value === 'later' && last} onClick={() => { setOpen(false); onCommand(value); }}>
        <Icon as={icon} size={17}/>{label}
      </button>)}
    </div>}
  </>;
}
