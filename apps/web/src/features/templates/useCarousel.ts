import {useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject} from 'react';

const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * A row of pages the browser scrolls itself, so a finger, a wheel and a trackpad all work and can be
 * interrupted. The page in the middle is read back from the scroll position. It starts at `start`, and
 * goes there again when `anchor` changes.
 */
export function useCarousel(count: number, start: number, anchor: unknown): {
  track: RefObject<HTMLDivElement | null>; index: number; onScroll: () => void; go: (to: number) => void; step: (by: 1 | -1) => void; onKeyDown: (event: KeyboardEvent) => void;
} {
  const track = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(start);
  // Where a running scroll ends, so a second press goes one page further instead of to the same one.
  const target = useRef<number | null>(null);
  const shown = useRef(index);
  shown.current = index;

  const width = () => {
    const [first, second] = track.current?.children ?? [];
    return first instanceof HTMLElement && second instanceof HTMLElement ? Math.abs(second.offsetLeft - first.offsetLeft) : 0;
  };
  const rtl = () => track.current !== null && getComputedStyle(track.current).direction === 'rtl';
  // Newer browsers answer scrollTo with a promise, which an effect must not return.
  const scrollTo = (to: number, behavior: ScrollBehavior) => { void track.current?.scrollTo({left: to * width() * (rtl() ? -1 : 1), behavior}); };

  useLayoutEffect(() => scrollTo(start, 'instant'), [start, anchor]);
  // A turned phone, a resized window: the same page stays in the middle.
  useLayoutEffect(() => {
    const element = track.current;
    if (!element) return undefined;
    let before = element.clientWidth;
    const observer = new ResizeObserver(() => {
      if (element.clientWidth === before) return;
      before = element.clientWidth;
      scrollTo(shown.current, 'instant');
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  function go(to: number) {
    const next = Math.max(0, Math.min(count - 1, to));
    target.current = next;
    scrollTo(next, still() ? 'instant' : 'smooth');
  }
  const step = (by: 1 | -1) => go((target.current ?? index) + by);
  return {track, index, go, step,
    onScroll() {
      const element = track.current, page = width();
      if (!element || !page) return;
      const nearest = Math.max(0, Math.min(count - 1, Math.round(Math.abs(element.scrollLeft) / page)));
      if (nearest === target.current) target.current = null;
      setIndex(nearest);
    },
    onKeyDown(event) {
      const along = {ArrowRight: 1, ArrowLeft: -1}[event.key];
      if (event.key === 'Home') go(0);
      else if (event.key === 'End') go(count - 1);
      else if (along) step((along > 0) === rtl() ? -1 : 1);
      else return;
      event.preventDefault();
    }};
}
