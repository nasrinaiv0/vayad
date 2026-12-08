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

/** Wide enough for list-and-preview layouts: from tablet width, as in the original 834 px tablet
 * references. Keep in step with the `.split`, `.editor-grid` and `.desk-only-block` rules in CSS. */
export const WIDE = '(min-width: 768px)';
