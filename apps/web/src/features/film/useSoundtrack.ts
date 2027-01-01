import {useEffect, useRef, useState} from 'react';
import {createSoundtrack, type Soundtrack} from './soundtrack';

// Give a cold decoder time to deliver the first sentence during the opening.
// As soon as both files settle, or at the deadline, play with whatever is ready.
const START_BUDGET_MS = 2700;

export function useSoundtrack(active: boolean, now: () => number, pace: (heard?: number) => void, seek: number) {
  const sound = useRef<Soundtrack | null>(null);
  const [ready, setReady] = useState(false);
  const [muted, setMuted] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [requested, setRequested] = useState(false);

  useEffect(() => () => { sound.current?.close(); sound.current = null; }, []);
  useEffect(() => {
    if (!active || ready || muted) return;
    let cancelled = false;
    const start = () => { if (!cancelled) setReady(true); };
    const timer = window.setTimeout(start, START_BUDGET_MS);
    // Strict Mode mounts twice in development. Only open a context for the live film.
    queueMicrotask(() => {
      if (cancelled) return;
      try {
        sound.current ??= createSoundtrack(setBlocked);
        sound.current.resume();
        void sound.current.ready.then(start, start);
      } catch {
        start(); // No Web Audio. The captions and gestures work independently.
      }
    });
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [active, ready, muted]);

  useEffect(() => {
    if (!active || !ready || muted) return;
    return sound.current?.play(now, pace);
  }, [active, ready, muted, now, pace, seek]);

  // Some browsers require resume() in a trusted gesture. If the device remains
  // silent after that first tap, further taps must still be able to pause the film.
  const enable = () => { sound.current?.resume(); setRequested(true); setMuted(false); };
  const toggle = () => { if (muted || blocked) enable(); else setMuted(true); };
  return {enable, toggle, ready: ready || muted, needsTap: !muted && blocked && !requested, quiet: muted || blocked, muted};
}
