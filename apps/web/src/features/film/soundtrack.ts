/** Stopping is never a click: the sound is gone after this many seconds. */
const FADE = .14;
/** How long joining in the middle of the film takes to reach full volume. */
const RISE = .25;
/** The music with the sounds of the picture, and the narrator. Both are as long as the film. */
const FILES = ['/film/score.m4a', '/film/voice.m4a'] as const;

export interface Soundtrack {
  ready: Promise<unknown>;
  resume: () => void;
  play: (now: () => number, permission: (blocked: boolean) => void) => () => void;
  close: () => void;
}

let fetched: Promise<Array<ArrayBuffer | null>> | null = null;
/** Gets each file once, also when the film is watched again. */
export function preloadSound(): Promise<Array<ArrayBuffer | null>> {
  return fetched ??= Promise.all(FILES.map(file => fetch(file).then(answer => answer.ok ? answer.arrayBuffer() : null).catch(() => null)))
    .then(files => { if (files.includes(null)) fetched = null; return files; });
}

/** Use the device's normal audio policy. Never force playback through a silent switch. */
export function createSoundtrack(): Soundtrack {
  const context = new AudioContext();
  // Reading a file uses it up, so each soundtrack reads its own copy.
  const ready = preloadSound().then(files => Promise.all(files.map(file => file ? context.decodeAudioData(file.slice(0)).catch(() => null) : null)));

  function begin(tracks: ReadonlyArray<AudioBuffer | null>, from: number): () => void {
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
    return () => fade(context.currentTime, FADE);
  }

  const resume = () => {
    if (context.state === 'suspended') void context.resume().catch(() => undefined);
  };

  return {
    ready, resume,
    play(now, permission) {
      // A suspended context may leave resume() pending indefinitely. Watch the actual
      // state instead and join at the current frame, even after a late permission.
      let active = true, stop: (() => void) | undefined;
      let tracks: ReadonlyArray<AudioBuffer | null> | undefined;
      const sync = () => {
        if (!active) return;
        const running = context.state === 'running';
        permission(!running && context.state === 'suspended');
        if (!running) { stop?.(); stop = undefined; }
        else if (tracks && !stop) stop = begin(tracks, now() + (context.outputLatency || 0));
      };
      context.addEventListener('statechange', sync);
      resume();
      sync();
      void ready.then(files => { tracks = files; sync(); });
      return () => {
        active = false;
        context.removeEventListener('statechange', sync);
        stop?.();
      };
    },
    close: () => { void context.close().catch(() => undefined); },
  };
}
