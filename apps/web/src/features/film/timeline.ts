/** The film's clock drives what is inside an element with the first mark, but not what lives by itself, such as the fox's breath. */
const DRIVEN = '[data-clock]', FREE = '[data-free]';
const SKIM_MS = 640;
/** Away quickly and in softly, for the moment a person jumps through the film. */
const ease = (part: number) => part < .5 ? 4 * part ** 3 : 1 - (2 - 2 * part) ** 3 / 2;

/** One film, one clock. It can be held, played from any moment, or wound forwards and backwards. */
export interface Timeline {
  now: () => number;
  /** Ease the picture toward a delayed output without cutting or restarting the narration. */
  pace: (heard?: number) => void;
  /** A fixed picture keeps the logical clock running without moving any graphics. */
  play: (still?: number) => void;
  hold: (still?: number) => void;
  /** Shows one moment, in seconds from the start, and holds it. */
  show: (at: number) => void;
  /** Winds to a moment, so that even a jump is no cut. `arrived` isn't called if something else happens first. */
  wind: (to: number, arrived: () => void) => void;
  /** Gives the movements back as they were at the start, so another clock finds all of them. */
  release: () => void;
}

/**
 * Every movement in the film starts with the film and waits for its turn with its delay. So all of them have the same
 * time at any moment, and setting that time sets the whole picture. Take it when the reel is in the page and new.
 */
export function createTimeline(reel: HTMLElement): Timeline {
  const motions = reel.getAnimations({subtree: true}).filter(({effect}) => {
    const target = effect instanceof KeyframeEffect ? effect.target : null;
    return target !== null && target.closest(DRIVEN) !== null && target.closest(FREE) === null;
  }).map(motion => ({motion, end: Number(motion.effect?.getComputedTiming().endTime ?? Infinity)}));
  // The first paint can trail the document clock during a cold start. Follow the actual
  // camera for moving scenes. For stills, measure elapsed time with the monotonic clock.
  // The document timeline can stop advancing when the browser has nothing to repaint.
  const camera = reel.querySelector('.film-world')?.getAnimations()[0];
  let at = 0, since: number | null = null, frame = 0, moving = false, speed = 1;
  const now = () => {
    if (since === null) return at;
    if (moving && camera?.currentTime != null) return Number(camera.currentTime) / 1000;
    return at + (performance.now() - since) * speed / 1000;
  };
  const set = (time: number, picture = time) => { at = time; for (const {motion} of motions) motion.currentTime = picture * 1000; };
  // Playing at no speed instead of pausing: a movement that is over would start again when it is told to play.
  const run = (rate: number) => {
    // At rate zero even completed effects can report "running". Starting
    // them again can bring back old captions, so use their actual end times.
    for (const {motion, end} of motions) {
      if (rate === 0 || at * 1000 < end) motion.playbackRate = rate;
    }
  };
  const hold = (still?: number) => {
    cancelAnimationFrame(frame);
    at = now();
    since = null;
    run(0);
    if (still !== undefined) set(at, still);
  };
  hold();
  return {
    now, hold,
    pace(heard) {
      if (since === null || (moving && camera?.playbackRate === 0)) return;
      const position = now();
      const ahead = heard === undefined ? 0 : position - heard;
      // Ignore normal device jitter. Leave a little headroom before returning to
      // full speed so a slow output doesn't keep switching the rate every tick.
      const rate = ahead > .16 ? .65 : ahead > (speed === 1 ? .075 : .03) ? .85 : 1;
      if (speed === rate) return;
      at = position;
      since = performance.now();
      speed = rate;
      if (moving) run(speed);
    },
    play: still => {
      hold();
      speed = 1;
      moving = still === undefined;
      set(at, still);
      if (moving) run(1);
      since = performance.now();
    },
    show: time => { hold(); set(time); },
    // The browser doesn't list a movement that stands outside its own time, so they go back to the start and run.
    release: () => { hold(); set(0); run(1); },
    wind: (to, arrived) => {
      hold();
      const from = at;
      // Start on the first painted frame. A busy display should not turn a
      // swipe into a cut, even if it drops frames partway through the move.
      let previous: number | undefined, elapsed = 0;
      const step = (time: number) => {
        elapsed += Math.min(100, Math.max(0, time - (previous ?? time)));
        previous = time;
        const part = Math.min(1, elapsed / SKIM_MS);
        set(from + (to - from) * ease(part));
        if (part < 1) frame = requestAnimationFrame(step); else arrived();
      };
      frame = requestAnimationFrame(step);
    },
  };
}
