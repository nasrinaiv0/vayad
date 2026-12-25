import {useRef, useState, type ReactNode, type SyntheticEvent} from 'react';
import {ChevronDown} from 'lucide-react';
import {Icon} from '../../components/ui/primitives';

/**
 * Extras that stay folded until wanted, or until they hold something. A value the browser refuses opens
 * them, so Continue never fails without a reason in view.
 */
export function More({title, filled, children}: {title: string; filled: boolean; children: ReactNode}) {
  const [open] = useState(filled);
  const starting = useRef(filled);
  function show(event: SyntheticEvent<HTMLDetailsElement>) {
    // The browser reports a fold that starts open as well. Only one the person opened comes into view.
    if (starting.current) { starting.current = false; return; }
    if (event.currentTarget.open) event.currentTarget.scrollIntoView({block: 'nearest'});
  }
  return <details className="ob-extra" open={open} onToggle={show} onInvalidCapture={e => { e.currentTarget.open = true; }}>
    <summary>{title}<Icon as={ChevronDown} size={18}/></summary><div>{children}</div></details>;
}
