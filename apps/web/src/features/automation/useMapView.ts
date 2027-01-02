import {useCallback, useEffect, useLayoutEffect, useRef, useState} from 'react';
import {prefersReducedMotion} from '../../lib/motion';
import {clampZoom, fitZoom, layoutWires, type Box, type Link, type Stub, type Wire} from './mapLayout';
import {android} from '../../utils/android';
import {usePinch} from './usePinch';

const paddingOf = (view: HTMLElement) => parseFloat(getComputedStyle(view).paddingLeft) || 0;
interface Measured { wires: readonly Wire[]; width: number; height: number; view: number }
type Places = ReadonlyMap<Element, {x: number; y: number}>;

/** An element's place inside the map before any zoom, so lines and boxes always share one scale. */
function boxIn(element: HTMLElement, map: HTMLElement): Box {
  let x = 0, y = 0;
  for (let at: Element | null = element; at instanceof HTMLElement && at !== map; at = at.offsetParent) { x += at.offsetLeft; y += at.offsetTop; }
  return {x, y, w: element.offsetWidth, h: element.offsetHeight};
}

/** Glide every part of the map from where it was. A part inside another only makes up the difference. */
function glide(map: HTMLElement, before: Places, after: Places) {
  if (prefersReducedMotion()) return;
  const moved = (element: Element | null | undefined) => {
    const from = element && before.get(element), to = element && after.get(element);
    return from && to ? {x: from.x - to.x, y: from.y - to.y} : {x: 0, y: 0};
  };
  const timing = {duration: 280, easing: 'cubic-bezier(.22, .86, .32, 1)'};
  for (const element of after.keys()) {
    if (!before.has(element)) { element.animate([{opacity: 0, transform: 'scale(.9)'}, {opacity: 1, transform: 'none'}], timing); continue; }
    const own = moved(element), outer = moved(element.parentElement?.closest('[data-flip]'));
    const x = own.x - outer.x, y = own.y - outer.y;
    if (x || y) element.animate([{transform: `translate(${x}px, ${y}px)`}, {transform: 'none'}], timing);
  }
  // Lines can't stretch with the boxes, so they come back once the boxes have almost arrived.
  map.querySelector('.map-lines')?.animate([{opacity: 0}, {opacity: 0, offset: .45}, {opacity: 1}], timing);
}

/**
 * Measures the boxes, draws the lines between them, and lets a large map be moved and zoomed.
 * `shape` changes when steps come, go or change places; only then do the boxes glide.
 */
export function useMapView({links, stubs, shape}: {links: readonly Link[]; stubs: readonly Stub[]; shape: string}) {
  const [view, setView] = useState<HTMLDivElement | null>(null);
  const [map, setMap] = useState<HTMLDivElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [measured, setMeasured] = useState<Measured>({wires: [], width: 0, height: 0, view: 0});
  const last = useRef<{shape: string; places: Places} | null>(null);

  const measure = useCallback(() => {
    if (!view || !map) return;
    const boxes = new Map(Array.from(map.querySelectorAll<HTMLElement>('[data-box]'), el => [el.dataset.box!, boxIn(el, map)]));
    const wires = layoutWires(links, stubs, boxes);
    const next = {wires, width: map.offsetWidth, height: map.offsetHeight, view: view.clientWidth - 2 * paddingOf(view)};
    setMeasured(old => JSON.stringify(old) === JSON.stringify(next) ? old : next);
    const places: Places = new Map(Array.from(map.querySelectorAll<HTMLElement>('[data-flip]'), el => [el, boxIn(el, map)]));
    if (last.current && last.current.shape !== shape) glide(map, last.current.places, places);
    last.current = {shape, places};
  }, [view, map, links, stubs, shape]);
  useLayoutEffect(measure, [measure]);
  useEffect(() => {
    if (!view || !map) return undefined;
    // Larger text, a longer name or a turned phone moves the boxes, and the lines with them.
    const watch = new ResizeObserver(measure);
    for (const element of [view, map, ...map.querySelectorAll('[data-box]')]) watch.observe(element);
    // The moving light rests while the map is off the screen.
    const seen = new IntersectionObserver(([entry]) => map.toggleAttribute('data-resting', !entry?.isIntersecting));
    seen.observe(map);
    return () => { watch.disconnect(); seen.disconnect(); };
  }, [view, map, measure]);

  /** Keep the point under the fingers, or the middle of the view, where it is. */
  const zoomTo = useCallback((value: number, at?: number) => {
    const next = clampZoom(value);
    if (view) {
      const from = at ?? view.clientWidth / 2, rtl = getComputedStyle(view).direction === 'rtl', way = rtl ? -1 : 1;
      const middle = (rtl ? view.clientWidth - from : from) - paddingOf(view), point = (way * view.scrollLeft + middle) / zoom;
      requestAnimationFrame(() => { view.scrollLeft = way * (point * next - middle); });
    }
    setZoom(next);
  }, [view, zoom]);
  // Refit after a posture change or edit, preserving an explicit map zoom between edits.
  useLayoutEffect(() => {
    if (!android || !measured.view || !measured.width) return;
    setZoom(fitZoom(measured.width, measured.view));
    if (view) view.scrollLeft = 0;
  }, [view, measured.width, measured.view, shape]);
  usePinch(android ? null : view, zoom, zoomTo);
  const large = measured.width > measured.view + 1;
  return {setView, setMap, wires: measured.wires, zoom, zoomTo, large,
    fit: () => zoomTo(fitZoom(measured.width, measured.view)), fitted: zoom === fitZoom(measured.width, measured.view),
    size: zoom === 1 ? undefined : {width: measured.width * zoom, height: measured.height * zoom}, viewWidth: measured.view};
}
