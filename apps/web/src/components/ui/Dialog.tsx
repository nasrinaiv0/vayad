import {useEffect, useId, useRef, type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import {X} from 'lucide-react';

interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  size?: 'sm' | 'md' | 'lg';
  /** Blocks Escape/close while an operation is in flight. */
  busy?: boolean;
  hideTitle?: boolean;
  children: ReactNode;
  footer?: ReactNode;
}

/**
 * Centered modal built on the native <dialog>: the browser provides the focus trap, inert
 * background and Escape handling. Focus returns to the opener on close.
 */
export function Dialog({open, onClose, title, description, size = 'md', busy = false, hideTitle = false, children, footer}: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const opener = useRef<Element | null>(null);
  const titleId = useId();
  const descriptionId = useId();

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

  return createPortal(
    <dialog
      ref={ref}
      className={'sheet sheet-' + size}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      // React re-dispatches close/cancel to ancestors (portals included): a nested dialog closing must not close this one.
      onCancel={event => { if (event.target === event.currentTarget && busy) event.preventDefault(); }}
      onClose={event => { if (event.target === event.currentTarget) handleClose(); }}
      onClick={event => { if (event.target === ref.current && !busy) ref.current?.close(); }}
    >
      {open && <div className="sheet-body">
        <header className="sheet-head">
          <h2 id={titleId} className={hideTitle ? 'visually-hidden' : undefined}>{title}</h2>
          <button type="button" className="icon-button" aria-label="Close" disabled={busy} onClick={() => ref.current?.close()}>
            <X aria-hidden="true" size={20} strokeWidth={1.75}/>
          </button>
        </header>
        {description && <p id={descriptionId} className="sheet-description">{description}</p>}
        <div className="sheet-content">{children}</div>
        {footer && <footer className="sheet-foot">{footer}</footer>}
      </div>}
    </dialog>,
    document.body,
  );
}
