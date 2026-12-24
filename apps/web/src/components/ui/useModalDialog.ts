import {useEffect, useRef, type RefObject} from 'react';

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
    if (open && !dialog.open) {
      opener.current = document.activeElement;
      dialog.showModal();
      dialog.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => () => {
    if (opener.current instanceof HTMLElement && opener.current.isConnected) opener.current.focus();
  }, []);

  function handleClose() {
    const target = opener.current;
    onClose();
    if (target instanceof HTMLElement && target.isConnected) requestAnimationFrame(() => target.focus());
  }
  return {ref, handleClose};
}
