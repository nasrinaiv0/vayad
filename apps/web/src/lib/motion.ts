import {useEffect, useRef, useState} from 'react';

export const prefersReducedMotion = () => document.documentElement.dataset.motion === 'reduce' || typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

const easeOutExpo = (t: number) => (t >= 1 ? 1 : 1 - 2 ** (-10 * t));

/**
 * Animates an integer (e.g. minor currency units) from its previous value to `target`.
 * Intermediate values are integers, so formatting stays exact, and the last frame is
 * always exactly `target`. Reduced motion jumps straight to the value.
 */
export function useCountUp(target: number, duration = 350): number {
  const [value, setValue] = useState(() => (prefersReducedMotion() ? target : 0));
  const from = useRef(value);
  useEffect(() => {
    if (prefersReducedMotion() || !Number.isSafeInteger(target)) { setValue(target); from.current = target; return undefined; }
    const start = performance.now();
    const origin = from.current;
    let frame = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const next = t >= 1 ? target : Math.round(origin + (target - origin) * easeOutExpo(t));
      setValue(next);
      if (t < 1) frame = requestAnimationFrame(tick);
      else from.current = target;
    };
    frame = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(frame); from.current = target; };
  }, [target, duration]);
  return value;
}

/** Light haptic tick on supporting devices (Android); silent elsewhere and under reduced motion. */
export function haptic(ms = 8): void {
  if (prefersReducedMotion()) return;
  if (typeof navigator.vibrate === 'function') navigator.vibrate(ms);
}
