import {useRef, type PointerEvent, type MouseEvent} from 'react';

/**
 * A tap beside a dialog. Both the press and the release have to be beside it: selecting text and letting go
 * outside also ends in a click on the dialog itself.
 */
export function useTapBeside(onTap: () => void) {
  const beside = useRef(false);
  return {
    onPointerDown: (event: PointerEvent) => { beside.current = event.target === event.currentTarget; },
    onPointerUp: (event: PointerEvent) => { if (event.target !== event.currentTarget) beside.current = false; },
    onClick: (event: MouseEvent) => { if (event.target === event.currentTarget && beside.current) onTap(); },
  };
}
