import {useEffect} from 'react';

/** Smaller viewport changes are browser toolbars collapsing, not a keyboard. */
const KEYBOARD_MIN_PX = 120;

/** Height of the on-screen keyboard covering the layout viewport, in CSS pixels (0 when closed). */
export function keyboardInset(layoutHeight: number, viewport: {height: number; offsetTop: number}): number {
  const covered = Math.round(layoutHeight - viewport.height - viewport.offsetTop);
  return covered >= KEYBOARD_MIN_PX ? covered : 0;
}

/**
 * Publishes the keyboard height as --keyboard-inset and data-keyboard on <html> as soon as the
 * keyboard opens (on tap, not on the first keystroke), so the composer can ride on top of it. Mobile
 * browsers shrink only the visual viewport for the keyboard, leaving fixed-bottom UI underneath it.
 */
export function useKeyboardInset(): void {
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return undefined;
    const root = document.documentElement;
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const inset = keyboardInset(window.innerHeight, viewport);
        root.style.setProperty('--keyboard-inset', `${inset}px`);
        if (inset > 0) root.dataset.keyboard = 'open';
        else delete root.dataset.keyboard;
      });
    };
    update();
    viewport.addEventListener('resize', update);
    viewport.addEventListener('scroll', update);
    return () => {
      cancelAnimationFrame(frame);
      viewport.removeEventListener('resize', update);
      viewport.removeEventListener('scroll', update);
      root.style.removeProperty('--keyboard-inset');
      delete root.dataset.keyboard;
    };
  }, []);
}
