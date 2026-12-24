import type {DockLens} from './useDockLens';
import {useCallback, useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent} from 'react';

/** Press this long without moving, or move this far, and a press on the dock becomes a slide. */
const HOLD_MS = 160;
const SLOP_PX = 6;
/** A click that follows a slide within this window came from the slide's release, not a tap. */
const CLICK_GUARD_MS = 80;

export interface DockScrub {
  /** Tab index under the finger while sliding, or null when the dock is at rest. */
  preview: number | null;
  onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void;
  /** Swallow the click that a slide's release would otherwise send to a button. */
  onClickCapture: (event: ReactMouseEvent<HTMLElement>) => void;
}

/**
 * Press-and-slide on the dock (owner direction, 15 December): hold or drag and the active pill grows and
 * follows the finger; release selects the tab beneath it. Taps and keyboard use are unchanged. The pill's
 * position is written straight to a CSS variable so sliding never re-renders React per frame.
 */
export function useDockScrub(count: number, onCommit: (index: number) => void, {press, move: follow, release}: DockLens): DockScrub {
  const [preview, setPreview] = useState<number | null>(null);
  const gesture = useRef<{id: number; x: number; nav: HTMLElement; timer: number; active: boolean; index: number} | null>(null);
  const guardUntil = useRef(0);
  const commit = useRef(onCommit);
  commit.current = onCommit;

  const place = useCallback((nav: HTMLElement, clientX: number) => {
    const rect = nav.getBoundingClientRect();
    const {direction, paddingLeft, paddingRight} = getComputedStyle(nav);
    const rtl = direction === 'rtl';
    const left = rect.left + parseFloat(paddingLeft), width = rect.width - parseFloat(paddingLeft) - parseFloat(paddingRight);
    const slot = width / count;
    const along = Math.min(Math.max(rtl ? left + width - clientX : clientX - left, 0), width);
    const offset = Math.min(Math.max(along - slot / 2, 0), width - slot);
    nav.style.setProperty('--drag-x', `${(rtl ? -offset : offset).toFixed(1)}px`);
    return Math.min(count - 1, Math.floor(along / slot));
  }, [count]);

  const begin = useCallback(() => {
    const g = gesture.current;
    if (!g || g.active) return;
    g.active = true;
    g.nav.setPointerCapture(g.id);
    g.index = place(g.nav, g.x);
    g.nav.dataset.scrub = 'on';
    setPreview(g.index);
  }, [place]);

  const end = useCallback((select: boolean) => {
    const g = gesture.current;
    gesture.current = null;
    if (!g) return;
    window.clearTimeout(g.timer);
    release(select);
    if (!g.active) return;
    delete g.nav.dataset.scrub;
    g.nav.style.removeProperty('--drag-x');
    if (g.nav.hasPointerCapture(g.id)) g.nav.releasePointerCapture(g.id);
    guardUntil.current = performance.now() + CLICK_GUARD_MS;
    setPreview(null);
    if (select) commit.current(g.index);
  }, [release]);

  useEffect(() => () => end(false), [end]);

  const onPointerDown = useCallback((event: ReactPointerEvent<HTMLElement>) => {
    if (!event.isPrimary || event.button !== 0) return;
    end(false);
    const nav = event.currentTarget;
    const start = event.clientX;
    gesture.current = {id: event.pointerId, x: start, nav, timer: window.setTimeout(begin, HOLD_MS), active: false, index: 0};
    press(place(nav, start), {x: start, y: event.clientY});
    const move = (e: PointerEvent) => {
      const g = gesture.current;
      if (!g || e.pointerId !== g.id) return;
      g.x = e.clientX;
      follow({x: e.clientX, y: e.clientY});
      if (!g.active && Math.abs(e.clientX - start) > SLOP_PX) begin();
      if (!g.active) return;
      const index = place(nav, e.clientX);
      if (index !== g.index) { g.index = index; setPreview(index); }
    };
    const finish = (e: PointerEvent) => {
      if (gesture.current && e.pointerId !== gesture.current.id) return;
      nav.removeEventListener('pointermove', move);
      nav.removeEventListener('pointerup', finish);
      nav.removeEventListener('pointercancel', finish);
      end(e.type === 'pointerup');
    };
    nav.addEventListener('pointermove', move);
    nav.addEventListener('pointerup', finish);
    nav.addEventListener('pointercancel', finish);
  }, [begin, end, place, press, follow]);

  const onClickCapture = useCallback((event: ReactMouseEvent<HTMLElement>) => {
    if (performance.now() < guardUntil.current) { event.preventDefault(); event.stopPropagation(); }
  }, []);

  return {preview, onPointerDown, onClickCapture};
}
