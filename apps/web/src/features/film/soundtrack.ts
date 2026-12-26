/** Stopping is never a click: the sound is gone after this many seconds. */
const FADE = .14;
/** How long joining in the middle of the film takes to reach full volume. */
const RISE = .25;
/** The music with the sounds of the picture, and the narrator. Both are as long as the film. */
const FILES = ['/film/score.m4a', '/film/voice.m4a'] as const;

export interface Soundtrack {
  /** Whether the browser lets the sound be heard. It says no until someone has tapped or pressed a key. */
  allowed: () => Promise<boolean>;
  /** Done once both files are ready to play. A file that can't be fetched or read stays silent. */
  ready: Promise<unknown>;
  /** Plays from where the film is, until `end` if there is one. Returns the way to stop it. */
  play: (now: () => number, end?: number) => () => void;
  close: () => void;
}

let fetched: Promise<Array<ArrayBuffer | null>> | null = null;
/** Gets the files ahead, while the first picture waits for a tap. Not for someone who asked for less data. */
export function fetchSound(): Promise<Array<ArrayBuffer | null>> {
  return fetched ??= Promise.all(FILES.map(file => fetch(file).then(answer => answer.ok ? answer.arrayBuffer() : null, () => null)))
    .then(files => { if (files.includes(null)) fetched = null; return files; });
}
export const savesData = () => {
  const connection: unknown = 'connection' in navigator ? navigator.connection : null;
  return typeof connection === 'object' && connection !== null && 'saveData' in connection && connection.saveData === true;
};

/** An iPhone's silent switch silences web audio, also the sound somebody just asked for, unless the page says what it plays. */
function playAs(type: 'playback' | 'auto') {
  if (!('audioSession' in navigator)) return;
  const session = navigator.audioSession;
  if (typeof session === 'object' && session !== null && 'type' in session) session.type = type;
}

/** Make it inside a tap. */
export function createSoundtrack(): Soundtrack {
  playAs('playback');
  const context = new AudioContext();
  // Reading a file uses it up, so each soundtrack reads its own copy.
  const ready = fetchSound().then(files => Promise.all(files.map(file => file ? context.decodeAudioData(file.slice(0)).catch(() => null) : null)));

  function begin(tracks: ReadonlyArray<AudioBuffer | null>, from: number, end: number | undefined): () => void {
    const volume = context.createGain(), at = context.currentTime;
    volume.gain.setValueAtTime(from > 0 ? 0 : 1, at);
    volume.gain.linearRampToValueAtTime(1, at + RISE);
    volume.connect(context.destination);
    const sources = tracks.flatMap(track => {
      if (!track || from >= track.duration) return [];
      const source = context.createBufferSource();
      source.buffer = track;
      source.connect(volume);
      source.start(at, from);
      return [source];
    });
    const fade = (when: number, length: number) => {
      volume.gain.cancelScheduledValues(when);
      volume.gain.setValueAtTime(when > at + RISE ? 1 : volume.gain.value, when);
      volume.gain.linearRampToValueAtTime(0, when + length);
      for (const source of sources) source.stop(when + length);
    };
    if (end !== undefined) fade(at + end - from, RISE);
    return () => fade(context.currentTime, FADE);
  }

  return {
    ready,
    allowed: () => Promise.race([context.resume(), new Promise(done => window.setTimeout(done, 300))])
      .then(() => context.state === 'running', () => false),
    play(now, end) {
      let wanted = true, stop: () => void = () => undefined;
      void Promise.all([ready, context.resume()]).then(([tracks]) => {
        // What is heard now left the program a moment ago, more so on wireless headphones.
        if (wanted) stop = begin(tracks, now() + (context.outputLatency || 0), end);
      }, () => undefined);
      return () => { wanted = false; stop(); };
    },
    close: () => { playAs('auto'); void context.close(); },
  };
}
