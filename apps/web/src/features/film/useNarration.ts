import {useEffect, useRef, useState} from 'react';
import {createNarrator, type Narrator} from './narrator';
import {SCENES, type SceneId} from './scenes';

const SOUND_KEY = 'vayad.film.sound';
function remembered(): boolean {
  try { return localStorage.getItem(SOUND_KEY) === '1'; } catch { return false; }
}
function remember(on: boolean) {
  try { if (on) localStorage.setItem(SOUND_KEY, '1'); else localStorage.removeItem(SOUND_KEY); } catch { /* it still counts for this visit */ }
}

/** Where the voice stopped, so a paused sentence carries on in the same place. */
interface Place {scene: SceneId; at: number}

/**
 * The narrator, off until someone turns the sound on. Each scene's words are read from their start, and only while the
 * film isn't `quiet`. `pace` gets the seconds a sentence still needs, or none when there is no voice to wait for.
 */
export function useNarration({scene, quiet, pace}: {scene: SceneId; quiet: boolean; pace: (left: number) => void}) {
  const [on, setOn] = useState(false);
  const narrator = useRef<Narrator | null>(null);
  const place = useRef<Place | null>(null);

  // Someone who chose the sound before gets it back, but only after a tap on this page, such as "Watch the introduction".
  useEffect(() => {
    if (!remembered() || !navigator.userActivation?.hasBeenActive) return undefined;
    let here = true;
    const voice = open();
    void voice?.allowed().then(heard => { if (here && heard) setOn(true); });
    return () => { here = false; };
  }, []);
  useEffect(() => () => { narrator.current?.close(); narrator.current = null; }, []);

  function open(): Narrator | null {
    try { return narrator.current ??= createNarrator(); } catch { return null; }
  }

  useEffect(() => {
    const voice = narrator.current;
    if (!on || quiet || !voice) return undefined;
    const from = place.current?.scene === scene ? place.current.at : 0;
    const stop = voice.speak(scene, from, pace);
    const next = SCENES[SCENES.findIndex(one => one.id === scene) + 1];
    if (next) voice.prepare(next.id);
    return () => { place.current = {scene, at: stop()}; pace(0); };
  }, [on, quiet, scene, pace]);

  const toggle = () => {
    const wanted = !on && open() !== null;
    place.current = null;
    remember(wanted);
    setOn(wanted);
  };
  return {on, toggle} as const;
}
