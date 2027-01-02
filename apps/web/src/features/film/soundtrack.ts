/** Stopping is never a click: the sound is gone after this many seconds. */
const FADE = .14;
/** How long joining in the middle of the film takes to reach full volume. */
const RISE = .25;
/** The music with the sounds of the picture, and the narrator. Both are as long as the film. */
const FILES = ['/film/voice.m4a', '/film/score.m4a'] as const;

export interface Soundtrack {
  ready: Promise<unknown>;
  resume: () => void;
  play: (now: () => number, pace: (heard?: number) => void) => () => void;
  close: () => void;
}

const fetched = new Map<string, Promise<ArrayBuffer | null>>();
/** Fetch each file once. A slow or missing music file must never silence the narrator. */
export function preloadSound() {
  return FILES.map(file => {
    const cached = fetched.get(file);
    if (cached) return cached;
    const request = new AbortController();
    const timer = window.setTimeout(() => request.abort(), 15_000);
    const bytes = fetch(file, {signal: request.signal})
      .then(answer => answer.ok ? answer.arrayBuffer() : null)
      .catch(() => null)
      .then(data => {
        window.clearTimeout(timer);
        if (!data) fetched.delete(file);
        return data;
      });
    fetched.set(file, bytes);
    return bytes;
  });
}

/** Use the device's normal audio policy. Never force playback through a silent switch. */
export function createSoundtrack(permission: (blocked: boolean) => void): Soundtrack {
  const context = new AudioContext();
  const available = new Set<AudioBuffer>();
  // Decoding consumes the buffer. Keep the original bytes for a replay.
  const files = preloadSound();
  const tracks = files.map(async file => {
    const bytes = await file;
    if (!bytes || context.state === 'closed') return;
    const track = await context.decodeAudioData(bytes.slice(0)).catch(() => null);
    if (track) available.add(track);
  });
  // Give each download 1.2s to arrive, then wait only for the decoders that
  // already have data. The player also limits the entire opening on slow CPUs.
  const deadline = new Promise<void>(done => window.setTimeout(done, 1200));
  const ready = Promise.all(files.map(async (file, i) => {
    if (await Promise.race([file, deadline])) await tracks[i];
  }));

  function begin(track: AudioBuffer, at: number, from: number): () => void {
    const volume = context.createGain();
    volume.gain.setValueAtTime(from > 0 ? 0 : 1, at);
    volume.gain.linearRampToValueAtTime(1, at + RISE);
    volume.connect(context.destination);
    const source = context.createBufferSource();
    source.buffer = track;
    source.connect(volume);
    source.start(at, from);
    return () => {
      const when = context.currentTime;
      volume.gain.cancelScheduledValues(when);
      volume.gain.setValueAtTime(when > at + RISE ? 1 : volume.gain.value, when);
      volume.gain.linearRampToValueAtTime(0, when + FADE);
      source.stop(when + FADE);
    };
  }

  // A browser can require a gesture even before the first track loads. Show
  // the sound cue then, so an early tap unlocks audio instead of pausing.
  const check = () => permission(context.state === 'suspended');
  context.addEventListener('statechange', check);
  const resume = () => {
    if (context.state === 'suspended') void context.resume().catch(() => undefined);
    check();
  };

  return {
    ready, resume,
    play(now, pace) {
      // A suspended context may leave resume() pending indefinitely. Watch the actual
      // state instead and join at the current frame, even after a late permission.
      let active = true;
      const playing = new Map<AudioBuffer, () => void>();
      let origin: number | undefined, timer: number | undefined;
      const silence = () => {
        window.clearInterval(timer);
        origin = undefined;
        pace();
        for (const stop of playing.values()) stop();
        playing.clear();
      };
      const sync = () => {
        if (!active) return;
        if (context.state !== 'running') { silence(); return; }
        // Start a pair together when possible. A late track joins the live
        // picture independently, without restarting the one already playing.
        const at = context.currentTime;
        const from = origin === undefined ? now() + (context.outputLatency || 0) : at - origin;
        for (const track of available) {
          if (!playing.has(track) && from < track.duration) playing.set(track, begin(track, at, from));
        }
        if (!playing.size || origin !== undefined) return;
        // Both sources share the device clock. Decoding the second source late
        // must not create a second time base. Never wait for a stopped clock.
        origin = at - from;
        let last = at;
        timer = window.setInterval(() => {
          if (!active || origin === undefined) return;
          const time = context.currentTime;
          pace(time > last && context.state === 'running' ? time - origin - (context.outputLatency || 0) : undefined);
          last = time;
        }, 160);
      };
      context.addEventListener('statechange', sync);
      resume();
      sync();
      for (const track of tracks) void track.then(sync);
      return () => {
        active = false;
        context.removeEventListener('statechange', sync);
        silence();
      };
    },
    close() {
      context.removeEventListener('statechange', check);
      void context.close().catch(() => undefined);
    },
  };
}
