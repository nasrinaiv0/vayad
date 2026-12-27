import {useId, useRef, type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import {X} from 'lucide-react';
import {BackButton} from './PageBar';
import {useModalDialog} from './useModalDialog';
import {useTapBeside} from './useTapBeside';

const WRITTEN = 'textarea, input:not([type=search], [type=checkbox], [type=radio], [type=file], [type=range], [type=color])';

interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  size?: 'sm' | 'md' | 'lg';
  /** Blocks Escape/close while an operation is in flight. */
  busy?: boolean;
  hideTitle?: boolean;
  /** Everything typed here is kept at once, so a tap beside the sheet may close it. Without this, such a tap does nothing once something was typed. */
  live?: boolean;
  /** Set on an inner step only: shows Back at the top left, and the phone's Back returns to the step before. */
  onBack?: (() => void) | undefined;
  children: ReactNode;
  footer?: ReactNode;
}

/** Centered modal built on the native <dialog>. */
export function Dialog({open, onClose, title, description, size = 'md', busy = false, hideTitle = false, live = false, onBack, children, footer}: DialogProps) {
  const {ref, handleClose} = useModalDialog(open, onClose);
  const titleId = useId();
  const descriptionId = useId();
  const written = useRef<Element | null>(null);
  const tapBeside = useTapBeside(() => { if (!busy && (live || !written.current?.isConnected)) ref.current?.close(); });

  return createPortal(
    <dialog
      ref={ref}
      className={'sheet sheet-' + size}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      // React re-dispatches close/cancel to ancestor handlers (through portals too): only this dialog's own events count.
      onCancel={event => { if (event.target === event.currentTarget && busy) event.preventDefault(); }}
      onClose={event => { if (event.target === event.currentTarget) handleClose(); }}
      onInput={event => { if (event.target instanceof Element && event.target.matches(WRITTEN)) written.current = event.target; }}
      {...tapBeside}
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
