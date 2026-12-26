import {useLayoutEffect, useState, useSyncExternalStore} from 'react';

/**
 * The large title at the top of a page reports here, so the bar above the page can show a small copy once the
 * large one has scrolled beneath it. An observer watches the title itself: nothing runs while the page scrolls.
 */
interface PageTitle { text: string; passed: boolean }
const NONE: PageTitle = {text: '', passed: false};
let current: PageTitle = NONE;
const listeners = new Set<() => void>();
function report(next: PageTitle) {
  if (next.text === current.text && next.passed === current.passed) return;
  current = next;
  listeners.forEach(listener => listener());
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
/** Read by the bar only, so nothing else draws again when the title passes. */
export const usePageTitle = (): PageTitle => useSyncExternalStore(subscribe, () => current, () => NONE);

/** The ref for a page's large title. */
export function useLargeTitle(text: string): (heading: HTMLElement | null) => void {
  const [heading, setHeading] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (!heading) return undefined;
    report({text, passed: false});
    const bar = document.querySelector<HTMLElement>('.app-header')?.offsetHeight ?? 0;
    const observer = new IntersectionObserver(([entry]) => {
      // A title below the screen is out of sight too, but it hasn't been scrolled past.
      if (entry) report({text, passed: !entry.isIntersecting && entry.boundingClientRect.top < bar});
    }, {rootMargin: `-${bar}px 0px 0px`});
    observer.observe(heading);
    return () => { observer.disconnect(); report(NONE); };
  }, [heading, text]);
  return setHeading;
}
