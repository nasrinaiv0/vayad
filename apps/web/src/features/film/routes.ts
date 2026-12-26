import {LENGTH} from './scenes';

/**
 * Where the camera, the sheet and the plane are during the film, in the stage's units and in degrees. Between two
 * places they move with `ease`, the easing of the way that starts there. The iPhone app follows the same routes.
 */
export interface Pose {at: number; x?: number; y?: number; z?: number; rx?: number; ry?: number; rz?: number; size?: number; ease?: string}

/** Off and to a stop like a camera on rails. */
const RAILS = 'cubic-bezier(.62, 0, .16, 1)';
/** The slow push while somebody speaks, so the picture never stands still. */
const PUSH = 'cubic-bezier(.35, .1, .65, .9)';
const LEAVE = 'cubic-bezier(.5, 0, .85, .55)', ARRIVE = 'cubic-bezier(.15, .45, .3, 1)';

/** The fox stands at the top of the world. The desk with the sheet is this far below. */
export const DESK = 64;

export const CAMERA: readonly Pose[] = [
  {at: 0, z: -7, ease: PUSH}, {at: 6.5, z: 3, ease: LEAVE},
  {at: 7.15, y: -DESK * .5, z: -4, rx: 7, rz: -1.6, ease: ARRIVE}, {at: 8.1, y: -DESK, ease: PUSH},
  {at: 14.4, y: -DESK, z: 1.5, ease: PUSH}, {at: 21, y: -DESK, ease: PUSH}, {at: 41, y: -DESK, ease: LEAVE},
  {at: 41.9, y: -DESK * .5, z: -8, rx: -8, rz: 2, ease: ARRIVE}, {at: 43.3, z: -3, ease: PUSH}, {at: LENGTH, z: 4},
];

export const SHEET: readonly Pose[] = [
  // Flat on the desk until the camera comes down, then it stands up to meet it.
  {at: 6.6, y: 12, z: -26, rx: 70, ease: RAILS}, {at: 8.5, y: -4, z: 9, rx: 7, ry: -13, rz: .8, ease: PUSH},
  {at: 10.5, y: -3.4, z: 13, rx: 7, ry: -8, rz: .5, ease: RAILS}, {at: 11.9, y: 0, z: 17, rx: 5, ry: -5, ease: PUSH},
  {at: 14.1, y: 0, z: 21, rx: 3, ry: -2, ease: RAILS}, {at: 15.6, y: .5, z: 17, rx: 5, ry: 17, rz: -1.4, ease: PUSH},
  {at: 18.7, y: .5, z: 21, rx: 5, ry: 10, rz: -.8, ease: RAILS}, {at: 20.3, y: .5, z: 18, rx: 4, ry: -14, rz: 1.2, ease: PUSH},
  {at: 20.8, y: .5, z: 18.6, rx: 4, ry: -13.4, rz: 1.1, ease: RAILS}, {at: 22.4, x: -14.35, y: .8, z: -34, rx: 4, ry: 39, ease: PUSH},
  // Into the folder of the map, and out of it when it is paid.
  {at: 24.2, x: -14, y: .8, z: -33, rx: 4, ry: 37, ease: 'cubic-bezier(.5, 0, .7, .4)'}, {at: 24.75, x: -8, y: -9, z: 36, rx: 4, ry: 14, rz: -9, size: .3, ease: 'cubic-bezier(.3, .3, .5, 1)'}, {at: 25.25, y: -5.57, z: 36, size: .035, ease: 'linear'},
  {at: 37.5, y: -5.57, z: 36, size: .035, ease: 'cubic-bezier(.2, .6, .3, 1)'}, {at: 38.2, y: -4.5, z: 36, rz: -4, size: .4, ease: RAILS}, {at: 39.2},
];

/** Vayad's plane: round the back of the fox, down to its place above it, and later down into the Send button. */
export const PLANE: readonly Pose[] = [
  {at: 3, x: -34, y: 30, z: -24, rz: -30, size: .6, ease: 'cubic-bezier(.3, .2, .6, .9)'},
  {at: 3.75, x: 13, y: 13, z: -22, rz: -58, size: .8, ease: 'cubic-bezier(.35, .2, .5, 1)'},
  {at: 4.3, x: 9, y: -1.5, z: 4, rz: -34, size: 1.08, ease: 'cubic-bezier(.4, .1, .3, 1)'},
  {at: 4.8, size: 1, ease: PUSH}, {at: 5.5, y: -.7, rz: -2, size: 1, ease: PUSH}, {at: 6.2, size: 1, ease: 'cubic-bezier(.4, 0, .5, 1)'},
  {at: 6.45, x: -1.6, y: -2, rz: 12, size: 1.04, ease: LEAVE}, {at: 7.15, x: 13, y: 42, z: 34, rz: 62, size: .82, ease: ARRIVE},
  {at: 7.8, x: 9.5, y: 92.3, z: 30, rz: 0, size: .157},
];

/** The folded sheet: a short run-up, then up to the fox, where Vayad's plane takes over. */
export const FLIGHT: readonly Pose[] = [
  {at: 40.5, size: 1, ease: 'cubic-bezier(.4, 0, .6, 1)'}, {at: 40.8, x: -3, y: 4, z: -4, rz: -9, size: .96, ease: LEAVE},
  {at: 41.7, x: 9, y: -26, z: -6, rz: 6, size: .8, ease: 'cubic-bezier(.2, .4, .5, 1)'}, {at: 42.5, x: 14, y: -DESK - 4, z: -10, rz: -16, size: .5},
];
export const HOME: readonly Pose[] = [
  {at: 42.5, x: 13, y: 4, z: -10, rz: -30, size: .7, ease: 'cubic-bezier(.3, .3, .3, 1)'}, {at: 43.2, size: 1, ease: PUSH}, {at: 44.4, y: -.7, rz: -2, size: 1, ease: PUSH}, {at: LENGTH, size: 1},
];

const placed = ({x = 0, y = 0, z = 0}: Pose) => `translate3d(${x}em, ${y}em, ${z}em)`;
const turned = ({rx = 0, ry = 0, rz = 0}: Pose) => `rotateX(${rx}deg) rotateY(${ry}deg) rotateZ(${rz}deg)`;
/** A thing turns around its own middle. */
export const thing = (pose: Pose) => `${placed(pose)} ${turned(pose)} scale(${pose.size ?? 1})`;
/** The camera turns around what it looks at, so the world is moved first. */
export const view = (pose: Pose) => `${turned(pose)} ${placed(pose)}`;

/** The route as one movement as long as the film. Before the first place and after the last it stands still. */
export function travel(element: Element, route: readonly Pose[], how: (pose: Pose) => string): Animation {
  const frames = route.map(pose => ({offset: pose.at / LENGTH, transform: how(pose), easing: pose.ease ?? 'linear'}));
  const first = frames[0], last = frames.at(-1);
  if (first && first.offset > 0) frames.unshift({...first, offset: 0, easing: 'linear'});
  if (last && last.offset < 1) frames.push({...last, offset: 1});
  return element.animate(frames, {duration: LENGTH * 1000, fill: 'both'});
}
