import {createContext, useContext, useState, type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import {ChevronLeft} from 'lucide-react';
import {usePageTitle} from '../../lib/pageTitle';
import {useBarInset} from '../../lib/useBarInset';
import {EdgeBlur} from './EdgeBlur';
import {Icon} from './primitives';

/**
 * The way back on every page inside another page (owner direction, 25 December 2026): always the word
 * "Back" beside its arrow. `label` says where to for screen readers and must start with "Back".
 */
export function BackButton({label = 'Back', disabled = false, onClick}: {label?: `Back${string}`; disabled?: boolean; onClick: () => void}) {
  return <button type="button" className="back-button" aria-label={label} disabled={disabled} onClick={onClick}>
    <Icon as={ChevronLeft} size={22}/><span>Back</span></button>;
}

/** The title row of a full-screen page. The page scrolls beneath it, so its live height is reserved below. */
export function PageBar({children}: {children: ReactNode}) {
  const [bar, setBar] = useState<HTMLDivElement | null>(null);
  useBarInset('--top-h', [bar], bar?.parentElement);
  return <div className="back-header" ref={setBar}><EdgeBlur/>{children}</div>;
}

/** A small copy of the page's large title, once that one has scrolled beneath the bar. The large one is read out. */
export function PassedTitle() {
  const {text, passed} = usePageTitle();
  return <span className="passed-title" data-shown={passed} aria-hidden="true">{text}</span>;
}

const ActionSlot = createContext<HTMLElement | null>(null);
/** Where the bar above the page keeps its one action. */
export const ActionSlotProvider = ActionSlot.Provider;
/** The page's one rare action, shown at the end of the bar above it. */
export function BarAction({children}: {children: ReactNode}) {
  const slot = useContext(ActionSlot);
  return slot && createPortal(children, slot);
}
