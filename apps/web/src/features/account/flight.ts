/** The way from stop to stop in a box of 320 by 104, and the milliseconds each part takes. The last one returns to the first stop. */
export const LEGS = [
  {path: 'M40 84C59.2 84 59.2 51 80 51S100.8 84 120 84', time: 2050},
  {path: 'M120 84C140.8 84 144 69 160 59C211 25 109 25 160 59C176 69 179.2 84 200 84', time: 2600},
  {path: 'M200 84C219.2 84 219.2 51 240 51S260.8 84 280 84', time: 2050},
  {path: 'M280 84C305.6 84 305.6 41 277 31C217.6 11 102.4 11 43 31C14.4 41 14.4 84 40 84', time: 3450},
] as const;
export const LAP = LEGS.reduce((sum, leg) => sum + leg.time, 0);

/** Small steps, so the loop looks round: one every 40 milliseconds. */
const STEP = 40;
/** How far behind the plane each dot of its trail flies, in milliseconds. */
const BEHIND = 65;
/** A stop lights up when the plane has this part of its way there behind it, just before it stands still. */
const ARRIVES = .74;
/** How long a stop takes to light up or go out. */
const FADE = 260;

/** The plane's whole lap. Its place is in `cqi`, so the browser moves it without any script, at every width. */
function lap(): Keyframe[] {
  const frames: Keyframe[] = [];
  let before = 0, heading = 0;
  for (const {path, time} of LEGS) {
    const way = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    way.setAttribute('d', path);
    const length = way.getTotalLength(), steps = Math.round(time / STEP);
    for (let step = 0; step <= steps; step++) {
      const part = step / steps, turn = 2 * Math.PI * part;
      // Leaves slowly and comes to a full stop over the next icon.
      const along = length * (part - Math.sin(turn) / (2 * Math.PI));
      const {x, y} = way.getPointAtLength(along);
      const back = way.getPointAtLength(along - .5), ahead = way.getPointAtLength(along + .5);
      const angle = Math.atan2(ahead.y - back.y, ahead.x - back.x) * 180 / Math.PI;
      // Keep turning the same way through the loop instead of spinning back at half a turn.
      heading += ((angle - heading) % 360 + 540) % 360 - 180;
      const bank = 22 * Math.sin(turn) - 8, near = 1 + (84 - y) * .0022;
      frames.push({
        offset: (before + part * time) / LAP,
        transform: `translate(${(x / 3.2).toFixed(3)}cqi, ${(y / 3.2).toFixed(3)}cqi) rotate(${heading.toFixed(2)}deg) rotateX(${bank.toFixed(2)}deg) scale(${near.toFixed(3)})`,
      });
    }
    before += time;
  }
  return frames;
}

/** When a stop is lit, on the same clock as the plane. The first one stays lit from the end of a lap into the next. */
function lit(stop: number): Keyframe[] {
  const switches = LEGS.map((_, at) => (LEGS.slice(0, at).reduce((sum, leg) => sum + leg.time, 0) + ARRIVES * LEGS[at]!.time) / LAP);
  const dark = {opacity: 0, scale: '.7'}, light = {opacity: 1, scale: '1'}, fade = FADE / LAP;
  const goes = switches[stop]!, comes = switches.at(stop - 1)!;
  const [first, second] = stop === 0 ? [light, dark] : [dark, light];
  const [one, two] = stop === 0 ? [goes, comes] : [comes, goes];
  return [{offset: 0, ...first}, {offset: one, ...first}, {offset: one + fade, ...second}, {offset: two, ...second}, {offset: two + fade, ...first}, {offset: 1, ...first}];
}

/** Flies the plane round and round while the drawing is on screen. Returns how to stop. */
export function fly(drawing: Element): () => void {
  const timing = {duration: LAP, iterations: Infinity}, way = lap();
  const motions = [
    ...[...drawing.querySelectorAll('.flight-paper')].map(plane => plane.animate(way, timing)),
    ...[...drawing.querySelectorAll('.flight-dot')].map((dot, at) => dot.animate(way, {...timing, iterationStart: 1 - (at + 1) * BEHIND / LAP})),
    ...[...drawing.querySelectorAll('.flight-lit')].map((light, at) => light.animate(lit(at), {...timing, easing: 'linear'})),
  ];
  const seen = new IntersectionObserver(([entry]) => {
    const now = motions[0]?.currentTime ?? 0;
    for (const motion of motions) {
      if (!entry?.isIntersecting) motion.pause();
      else if (motion.playState === 'paused') { motion.currentTime = now; motion.play(); }
    }
  });
  seen.observe(drawing);
  return () => { seen.disconnect(); for (const motion of motions) motion.cancel(); };
}
