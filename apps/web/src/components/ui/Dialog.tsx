import {useId, type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import {X} from 'lucide-react';
import {BackButton} from './PageBar';
import {useModalDialog} from './useModalDialog';

interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  size?: 'sm' | 'md' | 'lg';
  /** Blocks Escape/close while an operation is in flight. */
  busy?: boolean;
  hideTitle?: boolean;
  /** Set on an inner step only: shows Back at the top left, and the phone's Back returns to the step before. */
  onBack?: (() => void) | undefined;
  children: ReactNode;
  footer?: ReactNode;
}

/** Centered modal built on the native <dialog>. */
export function Dialog({open, onClose, title, description, size = 'md', busy = false, hideTitle = false, onBack, children, footer}: DialogProps) {
  const {ref, handleClose} = useModalDialog(open, onClose);
  const titleId = useId();
  const descriptionId = useId();

  return createPortal(
    <dialog
      ref={ref}
      className={'sheet sheet-' + size}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      // React re-dispatches close/cancel to ancestor handlers (through portals too): only this dialog's own events count.
      onCancel={event => { if (event.target === event.currentTarget && busy) event.preventDefault(); }}
      onClose={event => { if (event.target === event.currentTarget) handleClose(); }}
      onClick={event => { if (event.target === ref.current && !busy) ref.current?.close(); }}
    >
      {open && <div className="sheet-body">
        <header className="sheet-head">
          {onBack && <BackButton disabled={busy} onClick={onBack}/>}
          <h2 id={titleId} className={hideTitle ? 'visually-hidden' : undefined}>{title}</h2>
          <button type="button" className="icon-button sheet-close" aria-label="Close" disabled={busy} onClick={() => ref.current?.close()}>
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
