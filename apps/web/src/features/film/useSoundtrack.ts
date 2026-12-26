import {useEffect, useRef, useState} from 'react';
import {endOf, type Scene} from './scenes';
import {createSoundtrack, fetchSound, savesData, type Soundtrack} from './soundtrack';
import type {Mode} from './useFilm';

/** On a slow connection the film starts without the sound, which joins in when it is there. */
const PATIENCE_MS = 1500;

/**
 * The music, the sounds and the narrator, silent until someone asks for them. They follow the film's own clock, so
 * whoever turns the sound on in the middle hears what belongs to the picture.
 */
export function useSoundtrack({mode, scene, quiet, now}: {mode: Mode; scene: Scene; quiet: boolean; now: () => number}) {
  const [on, setOn] = useState(false);
  const sound = useRef<Soundtrack | null>(null);
  const waits = mode === 'waiting';

  useEffect(() => { if (waits && !savesData()) void fetchSound(); }, [waits]);
  useEffect(() => () => { sound.current?.close(); sound.current = null; }, []);

  // A still picture speaks its own scene and then stops. A moving film plays through.
  const still = mode === 'still' ? scene : null;
  const runs = on && !quiet && (mode === 'playing' || mode === 'still');
  useEffect(() => {
    if (!runs || !sound.current) return undefined;
    return still ? sound.current.play(() => still.start, endOf(still)) : sound.current.play(now);
  }, [runs, still, now]);

  /** Call it inside a tap. Resolves when the film can start with its sound. */
  async function turn(wanted: boolean): Promise<void> {
    if (wanted) {
      try { sound.current ??= createSoundtrack(); } catch { return; }
      const track = sound.current;
      await Promise.race([Promise.all([track.ready, track.allowed()]), new Promise(done => window.setTimeout(done, PATIENCE_MS))]);
    }
    setOn(wanted);
  }
  return {on, turn} as const;
}
