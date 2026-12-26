import {useEffect, useRef} from 'react';
import {topDialog} from '../components/ui/useModalDialog';
import {navigate, parseRoute} from './router';

declare global {
  interface Window {
    /** The Android app calls this for the Back button and gesture. False means there is nothing left to close. */
    vayadBack?: () => boolean;
  }
}

/** Things that open above the page without being a dialog, such as a menu. The last one closes first. */
const layers: Array<() => void> = [];

/** While the calling part is on the page, the phone's Back closes it before anything beneath. */
export function useBackLayer(close: () => void): void {
  const latest = useRef(close);
  useEffect(() => { latest.current = close; });
  useEffect(() => {
    const layer = () => latest.current();
    layers.push(layer);
    return () => { layers.splice(layers.indexOf(layer), 1); };
  }, []);
}

/**
 * Closes the topmost thing: a menu, then the inner step of a dialog, the dialog, the step or page on the screen.
 * A page or a step is left through its own Back button, so the phone does exactly what a tap there does. A button
 * that is switched off while something is being saved keeps the person where they are.
 */
export function phoneBack(): boolean {
  const layer = layers.at(-1);
  if (layer) { layer(); return true; }
  const dialog = topDialog();
  const back = [...(dialog ?? document).querySelectorAll<HTMLButtonElement>('.back-button')]
    .find(button => button.getClientRects().length > 0 && !button.closest('[inert]'));
  if (back) { back.click(); return true; }
  if (!dialog) return leaveMainPage();
  // The same question Escape asks: a dialog that is busy answers no and stays.
  if (dialog.dispatchEvent(new Event('cancel', {cancelable: true}))) dialog.close();
  return true;
}

/** Home is the first page, so the other main pages return to it before the phone leaves the app. */
function leaveMainPage(): boolean {
  const {view} = parseRoute(window.location.hash);
  if (view === 'home' || view === 'start') return false;
  navigate({view: view === 'signin' ? 'start' : 'home'}, {replace: true});
  return true;
}
