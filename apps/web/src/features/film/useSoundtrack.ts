import {useEffect, useRef, useState} from 'react';
import {createSoundtrack, type Soundtrack} from './soundtrack';

// Decode during the opening iris. A stalled connection must never hold up sign-in.
const START_BUDGET_MS = 1200;

export function useSoundtrack(active: boolean, now: () => number, seek: number) {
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
        sound.current ??= createSoundtrack();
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
    return sound.current?.play(now, setBlocked);
  }, [active, ready, muted, now, seek]);

  // Some browsers require resume() in a trusted gesture. If the device remains
  // silent after that first tap, further taps must still be able to pause the film.
  const enable = () => { sound.current?.resume(); setRequested(true); setMuted(false); };
  const toggle = () => { if (muted || blocked) enable(); else setMuted(true); };
  return {enable, toggle, ready: ready || muted, needsTap: !muted && blocked && !requested, quiet: muted || blocked, muted};
}
