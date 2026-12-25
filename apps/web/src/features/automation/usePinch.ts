import {useEffect, useRef} from 'react';

type Zoom = (value: number, at?: number) => void;

/**
 * Two fingers or a trackpad pinch zoom the map, and a mouse can drag it. One finger is left alone:
 * the browser scrolls the page or the map with it, so the map never holds a phone's page in place.
 */
export function usePinch(view: HTMLElement | null, zoom: number, zoomTo: Zoom) {
  const now = useRef({zoom, zoomTo});
  useEffect(() => { now.current = {zoom, zoomTo}; });
  useEffect(() => {
    if (!view) return undefined;
    let start: {distance: number; zoom: number} | null = null;
    let drag: {x: number; left: number} | null = null;
    const spread = ({touches}: TouchEvent) => {
      const [a, b] = touches;
      if (!a || !b || touches.length !== 2) return null;
      return {distance: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), at: (a.clientX + b.clientX) / 2 - view.getBoundingClientRect().left};
    };
    const touchStart = (event: TouchEvent) => { const fingers = spread(event); start = fingers && {distance: fingers.distance, zoom: now.current.zoom}; };
    const touchMove = (event: TouchEvent) => {
      const fingers = spread(event);
      if (!fingers || !start) return;
      event.preventDefault();
      now.current.zoomTo(start.zoom * fingers.distance / start.distance, fingers.at);
    };
    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      now.current.zoomTo(now.current.zoom * Math.exp(-event.deltaY / 200), event.clientX - view.getBoundingClientRect().left);
    };
    const down = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse' || event.button !== 0 || event.target instanceof Element && event.target.closest('button')) return;
      drag = {x: event.clientX, left: view.scrollLeft};
    };
    const move = (event: PointerEvent) => { if (drag) view.scrollLeft = drag.left - event.clientX + drag.x; };
    const up = () => { drag = null; };
    view.addEventListener('touchstart', touchStart, {passive: true});
    view.addEventListener('touchmove', touchMove, {passive: false});
    view.addEventListener('wheel', wheel, {passive: false});
    view.addEventListener('pointerdown', down);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return () => {
      view.removeEventListener('touchstart', touchStart);
      view.removeEventListener('touchmove', touchMove);
      view.removeEventListener('wheel', wheel);
      view.removeEventListener('pointerdown', down);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
  }, [view]);
}
