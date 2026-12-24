import {useRef, type MouseEvent, type PointerEvent, type RefObject} from 'react';

const TAP_PX = 4;
const CLOSE_AFTER_PX = 110;
const FLICK_PX_PER_MS = .6;

/** Drag the sheet's handle down to close it. Letting go early springs it back; a tap still presses the handle. */
export function useSheetDrag(sheet: RefObject<HTMLElement | null>, onClose: () => void) {
  const from = useRef<{y: number; at: number; moved: number} | null>(null);
  const dragged = useRef(false);
  const place = (y: number | null) => {
    const element = sheet.current;
    if (!element) return;
    element.toggleAttribute('data-dragging', y !== null);
    if (y === null) element.style.removeProperty('--drag'); else element.style.setProperty('--drag', y + 'px');
  };
  function end(event: PointerEvent<HTMLElement>) {
    const start = from.current;
    from.current = null;
    if (!start) return;
    place(null);
    const speed = start.moved / Math.max(1, event.timeStamp - start.at);
    if (event.type === 'pointerup' && (start.moved > CLOSE_AFTER_PX || (start.moved > 24 && speed > FLICK_PX_PER_MS))) onClose();
  }
  return {
    onPointerDown(event: PointerEvent<HTMLElement>) {
      if (event.button !== 0) return;
      dragged.current = false;
      from.current = {y: event.clientY, at: event.timeStamp, moved: 0};
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    onPointerMove(event: PointerEvent<HTMLElement>) {
      if (!from.current) return;
      from.current.moved = Math.max(0, event.clientY - from.current.y);
      if (from.current.moved > TAP_PX) dragged.current = true;
      if (dragged.current) place(from.current.moved);
    },
    onPointerUp: end, onPointerCancel: end,
    // The browser sends a click after a drag. The drag already decided.
    onClickCapture(event: MouseEvent<HTMLElement>) {
      if (!dragged.current) return;
      dragged.current = false;
      event.stopPropagation();
    },
  };
}
