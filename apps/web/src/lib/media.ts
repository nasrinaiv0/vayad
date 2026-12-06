import {useSyncExternalStore} from 'react';

/** Subscribes to a CSS media query; used only for interaction choices, never for layout. */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    onChange => {
      const list = window.matchMedia(query);
      list.addEventListener('change', onChange);
      return () => list.removeEventListener('change', onChange);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

export const WIDE = '(min-width: 1024px)';
