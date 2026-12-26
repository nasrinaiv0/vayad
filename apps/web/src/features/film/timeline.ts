/** The film's clock drives what is inside an element with the first mark, but not what lives by itself, such as the fox's breath. */
const DRIVEN = '[data-clock]', FREE = '[data-free]';
const SKIM_MS = 640;
/** Away quickly and in softly, for the moment a person jumps through the film. */
const ease = (part: number) => part < .5 ? 4 * part ** 3 : 1 - (2 - 2 * part) ** 3 / 2;

/** One film, one clock. It can be held, played from any moment, or wound forwards and backwards. */
export interface Timeline {
  now: () => number;
  play: () => void;
  hold: () => void;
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
  });
  let at = 0, since: number | null = null, frame = 0;
  const now = () => since === null ? at : at + (Number(document.timeline.currentTime) - since) / 1000;
  const set = (time: number) => { at = time; for (const motion of motions) motion.currentTime = time * 1000; };
  // Playing at no speed instead of pausing: a movement that is over would start again when it is told to play.
  const run = (speed: 0 | 1) => { for (const motion of motions) motion.playbackRate = speed; };
  const hold = () => { cancelAnimationFrame(frame); at = now(); since = null; run(0); };
  hold();
  return {
    now, hold,
    play: () => { hold(); set(at); run(1); since = Number(document.timeline.currentTime); },
    show: time => { hold(); set(time); },
    // The browser doesn't list a movement that stands outside its own time, so they go back to the start and run.
    release: () => { hold(); set(0); run(1); },
    wind: (to, arrived) => {
      hold();
      const from = at, begin = performance.now();
      const step = (time: number) => {
        const part = Math.min(1, Math.max(0, time - begin) / SKIM_MS);
        set(from + (to - from) * ease(part));
        if (part < 1) frame = requestAnimationFrame(step); else arrived();
      };
      frame = requestAnimationFrame(step);
    },
  };
}
