import {useState, type ReactNode} from 'react';
import {ChevronLeft} from 'lucide-react';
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

/** The title row of a page inside another page. The page scrolls beneath it, so its live height is reserved below. */
export function PageBar({children}: {children: ReactNode}) {
  const [bar, setBar] = useState<HTMLDivElement | null>(null);
  useBarInset('--top-h', [bar], bar?.parentElement);
  return <div className="back-header" ref={setBar}><EdgeBlur/>{children}</div>;
}
