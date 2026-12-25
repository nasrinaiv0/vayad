import type {SceneId} from './scenes';

/** Stopping is never a click: the voice is gone after this many seconds. */
const FADE = .12;
/** How long carrying on in the middle of a sentence takes to reach full volume. */
const RISE = .04;

/** Stops the voice and returns how far it came, in seconds. */
export type Stop = () => number;

export interface Narrator {
  /** Whether the browser lets the voice be heard. It says no until someone has tapped or pressed a key. */
  allowed: () => Promise<boolean>;
  /** Reads a scene's words from a moment on. `started` gets the seconds left once the voice is really heard. */
  speak: (scene: SceneId, from: number, started: (left: number) => void) => Stop;
  /** Fetches a scene's words ahead, so they start on time. */
  prepare: (scene: SceneId) => void;
  close: () => void;
}

/** An iPhone's silent switch silences web audio, also the voice somebody just asked for, unless the page says what it plays. */
function playAs(type: 'playback' | 'auto') {
  if (!('audioSession' in navigator)) return;
  const session = navigator.audioSession;
  if (typeof session === 'object' && session !== null && 'type' in session) session.type = type;
}

/** One voice, one file per scene. Make it inside a tap. A file that can't be fetched or read stays silent. */
export function createNarrator(): Narrator {
  playAs('playback');
  const context = new AudioContext();
  const clips = new Map<SceneId, Promise<AudioBuffer | null>>();

  async function load(scene: SceneId): Promise<AudioBuffer | null> {
    try {
      const file = await fetch(`/film/${scene}.m4a`);
      if (file.ok) return await context.decodeAudioData(await file.arrayBuffer());
    } catch { /* The film goes on without this sentence. */ }
    clips.delete(scene); // The next visit to this scene tries again.
    return null;
  }
  function clip(scene: SceneId): Promise<AudioBuffer | null> {
    const known = clips.get(scene) ?? load(scene);
    clips.set(scene, known);
    return known;
  }

  function begin(clip: AudioBuffer, from: number): Stop {
    const source = context.createBufferSource(), volume = context.createGain(), at = context.currentTime;
    source.buffer = clip;
    volume.gain.setValueAtTime(from > 0 ? 0 : 1, at);
    volume.gain.linearRampToValueAtTime(1, at + RISE);
    source.connect(volume).connect(context.destination);
    source.start(at, from);
    return () => {
      const now = context.currentTime;
      volume.gain.cancelScheduledValues(now);
      volume.gain.setValueAtTime(volume.gain.value, now);
      volume.gain.linearRampToValueAtTime(0, now + FADE);
      source.stop(now + FADE);
      return Math.min(clip.duration, from + now - at);
    };
  }

  return {
    allowed: () => Promise.race([context.resume(), new Promise(done => window.setTimeout(done, 300))])
      .then(() => context.state === 'running', () => false),
    prepare: scene => { void clip(scene); },
    speak(scene, from, started) {
      let wanted = true, stop: Stop = () => from;
      void Promise.all([clip(scene), context.resume()]).then(([sentence]) => {
        if (!wanted || !sentence || from >= sentence.duration) return;
        stop = begin(sentence, from);
        started(sentence.duration - from);
      }, () => undefined);
      return () => { wanted = false; return stop(); };
    },
    close: () => { playAs('auto'); void context.close(); },
  };
}
