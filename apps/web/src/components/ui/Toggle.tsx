import {useId, useRef, type PointerEvent, type ReactNode} from 'react';
import {haptic} from '../../lib/motion';

/** How far the thumb slides, in pixels. Matches `--switch-travel` in components.css. */
const TRAVEL = 21;
/** Smaller movements are taps by an unsteady finger. */
const DRAG_START = 4;

interface ToggleProps {
  label: string; checked: boolean; onChange: (value: boolean) => void; disabled?: boolean; description?: string;
}

/** An iOS switch: tap it, slide the thumb, or press Space. */
export function Toggle({label, checked, onChange, disabled = false, description}: ToggleProps) {
  const id = useId();
  const drag = useRef<{x: number; sign: 1 | -1; position: number; moved: boolean} | null>(null);
  /** The browser sends a click after a slide. The slide already chose the value. */
  const slid = useRef(false);

  const choose = (next: boolean) => {
    if (next === checked) return;
    haptic();
    onChange(next);
  };
  const start = (event: PointerEvent<HTMLButtonElement>) => {
    slid.current = false;
    if (!event.isPrimary || event.button !== 0) return;
    drag.current = {x: event.clientX, sign: getComputedStyle(event.currentTarget).direction === 'rtl' ? -1 : 1, position: checked ? 1 : 0, moved: false};
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const move = (event: PointerEvent<HTMLButtonElement>) => {
    const from = drag.current;
    if (!from) return;
    const distance = (event.clientX - from.x) * from.sign;
    if (!from.moved && Math.abs(distance) < DRAG_START) return;
    from.moved = true;
    from.position = Math.min(1, Math.max(0, (checked ? 1 : 0) + distance / TRAVEL));
    // Written straight to the element, so following a finger never re-renders the page.
    event.currentTarget.style.setProperty('--switch-position', String(from.position));
  };
  const finish = (event: PointerEvent<HTMLButtonElement>, commit: boolean) => {
    const from = drag.current;
    drag.current = null;
    event.currentTarget.style.removeProperty('--switch-position');
    if (!from?.moved) return;
    slid.current = true;
    if (commit) choose(from.position > .5);
  };

  return <span className="toggle-wrap">
    <button type="button" role="switch" aria-checked={checked} aria-label={label} aria-describedby={description ? id : undefined}
      className="toggle" disabled={disabled} onPointerDown={start} onPointerMove={move}
      onPointerUp={event => finish(event, true)} onPointerCancel={event => finish(event, false)}
      onClick={() => { if (slid.current) slid.current = false; else choose(!checked); }}>
      <span className="toggle-thumb" aria-hidden="true"/>
    </button>
    {description && <span id={id} className="visually-hidden">{description}</span>}
  </span>;
}

/** A form row whose words also turn the switch on and off. */
export function SwitchRow({children, ...toggle}: ToggleProps & {children?: ReactNode}) {
  return <label className="switch-row"><span>{children ?? toggle.label}</span><Toggle {...toggle}/></label>;
}
