import {useEffect, useLayoutEffect, useRef, useSyncExternalStore, type RefObject} from 'react';

/** Open modal dialogs, lowest first. Everything outside the last one is inert. */
let stack: readonly HTMLDialogElement[] = [];
const listeners = new Set<() => void>();
function change(next: readonly HTMLDialogElement[]) {
  stack = next;
  listeners.forEach(listener => listener());
}
const lift = (dialog: HTMLDialogElement) => change([...stack.filter(open => open !== dialog), dialog]);
const drop = (dialog: HTMLDialogElement) => { if (stack.includes(dialog)) change(stack.filter(open => open !== dialog)); };

/** A dialog that was just closed stays in the list until the browser says so, a moment later. It no longer counts. */
export const topDialog = (): HTMLDialogElement | null => stack.filter(dialog => dialog.open).at(-1) ?? null;
/** The dialog a message has to appear in to be seen, read out and tapped, or null when none is open. */
export function useTopDialog(): HTMLDialogElement | null {
  return useSyncExternalStore(listener => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, topDialog, () => null);
}

/**
 * Opens a native <dialog>: the browser provides the focus trap, inert background and Escape handling.
 * Focus returns to the opener on close.
 */
export function useModalDialog(open: boolean, onClose: () => void): {ref: RefObject<HTMLDialogElement | null>; handleClose: () => void} {
  const ref = useRef<HTMLDialogElement>(null);
  const opener = useRef<Element | null>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (!open) {
      if (dialog.open) dialog.close();
      return;
    }
    if (!dialog.open) {
      opener.current = document.activeElement;
      dialog.showModal();
      dialog.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    }
    lift(dialog);
  }, [open]);

  // Before the next paint, so a message shown as its dialog goes away moves to the page at once.
  useLayoutEffect(() => {
    const dialog = ref.current;
    return () => { if (dialog) drop(dialog); };
  }, []);
  useEffect(() => () => {
    if (opener.current instanceof HTMLElement && opener.current.isConnected) opener.current.focus();
  }, []);

  function handleClose() {
    if (ref.current) drop(ref.current);
    const target = opener.current;
    onClose();
    if (target instanceof HTMLElement && target.isConnected) requestAnimationFrame(() => target.focus());
  }
  return {ref, handleClose};
}
