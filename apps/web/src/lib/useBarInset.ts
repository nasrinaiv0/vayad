import {useLayoutEffect} from 'react';

/**
 * Pages scroll beneath the header and the bottom bar. This keeps the bars' live height in a CSS variable on
 * `target`, so a page can start and end clear of them, including while the composer grows or text is enlarged.
 */
export function useBarInset(name: '--top-h' | '--bottom-h' | '--error-h', bars: ReadonlyArray<HTMLElement | null>, target: HTMLElement | null = null): void {
  const [first = null, second = null] = bars;
  useLayoutEffect(() => {
    const shown = [first, second].filter(bar => bar !== null);
    if (!shown.length) return undefined;
    const {style} = target ?? document.documentElement;
    const measure = () => style.setProperty(name, shown.reduce((sum, bar) => sum + Math.ceil(bar.getBoundingClientRect().height), 0) + 'px');
    measure();
    const observer = new ResizeObserver(measure);
    shown.forEach(bar => observer.observe(bar));
    return () => observer.disconnect();
  }, [name, first, second, target]);
}
