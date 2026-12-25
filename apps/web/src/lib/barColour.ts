import {useLayoutEffect} from 'react';
import {darkBars} from '../utils/android';
import {usePreferences} from './preferences';

/* The browser's bar and the phone's status bar take the colour in the theme-color tags. The introduction film turns
   those tags black while it plays. */

const CANVAS = {light: '#f4f4f4', dark: '#000000'} as const;
const DARK = '(prefers-color-scheme: dark)';
const tags = () => [...document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')];

/** Keeps the tags in step with the theme chosen in Vayad. "System" gives each tag its own colour back. */
export function useBarColour(): void {
  const [{theme}] = usePreferences();
  useLayoutEffect(() => {
    for (const tag of tags()) tag.content = CANVAS[theme !== 'system' ? theme : tag.media === DARK ? 'dark' : 'light'];
  }, [theme]);
}

/** Android's own bars can't read the tags, so the shell is told whenever the one in use turns dark or light. */
export function followBarColour(): void {
  const tell = () => darkBars(tags().some(tag => tag.content === CANVAS.dark && matchMedia(tag.media || 'all').matches));
  new MutationObserver(tell).observe(document.head, {subtree: true, attributes: true, attributeFilter: ['content']});
  matchMedia(DARK).addEventListener('change', tell);
  tell();
}
