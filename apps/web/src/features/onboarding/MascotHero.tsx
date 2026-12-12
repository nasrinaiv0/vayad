import {useRef, type PointerEvent} from 'react';
import type {Motion} from '../../../../../src/mascot';
import {prefersReducedMotion} from '../../lib/motion';
import {Aries} from '../../Aries';
import {Celebration} from './Celebration';

export type Mood = Motion;
/** Largest tilt toward the pointer, in degrees: enough to read as depth, never enough to distract. */
const MAX_TILT_DEG = 10;

/**
 * Aries on a small lit stage above each onboarding step. It plays a rig motion per step and per
 * reaction, tilts in 3D toward a fine pointer (CSS variables only, no re-render), and celebrates
 * with a burst behind it when onboarding completes.
 */
export function MascotHero({mood, replay, celebrate}: {mood: Mood; replay: number; celebrate: boolean}) {
  const stage = useRef<HTMLDivElement>(null);
  function tilt(event: PointerEvent<HTMLDivElement>) {
    const el = stage.current;
    if (!el || event.pointerType !== 'mouse' || prefersReducedMotion()) return;
    const box = el.getBoundingClientRect();
    const x = (event.clientX - box.left) / box.width - 0.5;
    const y = (event.clientY - box.top) / box.height - 0.5;
    el.style.setProperty('--tilt-x', `${(-y * MAX_TILT_DEG).toFixed(2)}deg`);
    el.style.setProperty('--tilt-y', `${(x * MAX_TILT_DEG).toFixed(2)}deg`);
  }
  function reset() {
    stage.current?.style.removeProperty('--tilt-x');
    stage.current?.style.removeProperty('--tilt-y');
  }
  return <div ref={stage} className={'ob-hero' + (celebrate ? ' celebrating' : '')} aria-hidden="true" onPointerMove={tilt} onPointerLeave={reset}>
    {celebrate && <Celebration/>}
    <span className="ob-hero-glow"/>
    <div className="ob-hero-mascot"><Aries motion={mood} replay={replay}/></div>
    <span className="ob-hero-shadow"/>
  </div>;
}
