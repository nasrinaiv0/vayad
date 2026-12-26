import {useEffect, useRef, type RefObject} from 'react';
import {useBackLayer} from '../../lib/phoneBack';

/**
 * What every small menu owes the keyboard: focus moves in as it opens, the arrow keys, Home and End move along it,
 * Escape and a press outside close it, and Tab closes it on the way out. Call it from the menu itself, which is
 * only on the page while it is open. `close` says whether focus belongs back on the button that opened the menu.
 */
export function useMenu(close: (refocus: boolean) => void): RefObject<HTMLDivElement | null> {
  const menu = useRef<HTMLDivElement>(null);
  const latest = useRef(close);
  useEffect(() => { latest.current = close; });
  useBackLayer(() => close(true));

  useEffect(() => {
    const items = () => [...menu.current?.querySelectorAll<HTMLElement>('[role^=menuitem]:not(:disabled)') ?? []];
    items()[0]?.focus();
    // The focus shows only the first choice. A menu low on the screen has to come up as a whole.
    menu.current?.scrollIntoView({block: 'nearest'});
    const onKey = (event: KeyboardEvent) => {
      const all = items();
      const at = all.findIndex(item => item === document.activeElement);
      const to = {ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: all.length - 1}[event.key];
      // Escape belongs to the menu alone. The dialog around it stays open.
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); latest.current(true); }
      else if (event.key === 'Tab') latest.current(false);
      else if (to !== undefined) { event.preventDefault(); all[(to + all.length) % all.length]?.focus(); }
    };
    const onPress = ({target}: PointerEvent) => {
      if (target instanceof Element && !menu.current?.contains(target) && !target.closest('[aria-haspopup="menu"]')) latest.current(false);
    };
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onPress);
    return () => { document.removeEventListener('keydown', onKey, true); document.removeEventListener('pointerdown', onPress); };
  }, []);
  return menu;
}
