/**
 * The score sheet of the introduction. The film is one continuous shot of `LENGTH` seconds, and every time below is
 * measured from its start, for the picture, the words, the voice and the music alike. The music has 100 beats a minute,
 * so a beat lasts .6 seconds, a bar 2.4, and what matters in the picture happens on a beat. The iPhone app uses the
 * same numbers (tests/test_introduction.py compares them), and tools/film/score.py puts its sounds on them.
 */
export type SceneId = 'open' | 'write' | 'style' | 'plan' | 'share';

/** Words as the narrator says them, from `at` to `until`. They are also the captions, so both must be the same. */
export interface Said {as: 'title' | 'line'; text: string; at: number; until: number}
export interface Scene {id: SceneId; start: number; title: string; said: readonly Said[]; premium?: true;
  /** The moment that shows the scene finished, for someone who steps through a still film. */
  still: number}

export const LENGTH = 45.6;

/** The film may say only what Vayad does today. Anything a plan unlocks carries its tag. */
export const SCENES: readonly [Scene, Scene, Scene, Scene, Scene] = [
  {id: 'open', start: 0, still: 6.1, title: 'Meet Vayad', said: [
    {as: 'title', text: 'You did the work.', at: .9, until: 1.9},
    {as: 'line', text: 'Asking to be paid should feel easy.', at: 2.2, until: 4.2},
    {as: 'title', text: 'Meet Vayad.', at: 4.8, until: 5.8}]},
  {id: 'write', start: 7.2, still: 13.8, title: 'Just say it, like a message', said: [
    {as: 'title', text: 'Just say it, like a message.', at: 7.6, until: 9.2},
    {as: 'line', text: 'Aries turns one line into a draft.', at: 9.9, until: 11.9},
    {as: 'line', text: 'You check it before you use it.', at: 12.3, until: 13.9}]},
  {id: 'style', start: 14.4, still: 20.7, title: 'Then make it yours', said: [
    {as: 'title', text: 'Then make it yours.', at: 14.7, until: 15.9},
    {as: 'line', text: 'Add your logo, or simply your name.', at: 16.3, until: 18.4},
    {as: 'line', text: 'Premium adds even more designs.', at: 18.9, until: 20.8}]},
  {id: 'plan', start: 21.6, still: 34.78, title: 'Plan every reminder', premium: true, said: [
    {as: 'title', text: 'People forget.', at: 21.95, until: 23},
    {as: 'line', text: 'That’s okay.', at: 23.1, until: 24},
    {as: 'title', text: 'Plan every reminder.', at: 24.25, until: 25.65},
    {as: 'line', text: 'Choose when to ask, and when to stop.', at: 25.85, until: 27.9},
    {as: 'line', text: 'Then test it. Nothing is sent.', at: 28.1, until: 30.1},
    {as: 'line', text: 'It checks for payments and replies first.', at: 31.6, until: 33.7},
    {as: 'line', text: 'Once it’s paid, the reminders stop.', at: 34.9, until: 36.9}]},
  {id: 'share', start: 38.4, still: 44.4, title: 'And off it goes', said: [
    {as: 'line', text: 'Share a PDF that looks just like your screen.', at: 38.5, until: 40.9},
    {as: 'title', text: 'And off it goes!', at: 41.2, until: 42.2},
    {as: 'line', text: 'Ready when you are.', at: 43.2, until: 44.3}]},
];
export const endOf = (scene: Scene): number => SCENES[SCENES.indexOf(scene) + 1]?.start ?? LENGTH;

/** What happens in the picture, and is heard. */
export const CUES = {
  // The plane comes to the fox, lands with the film's title, and leads the way down.
  arrive: 3, land: 4.8, dive: 6.4,
  // It becomes the Send button. The message is typed, sent, and writes the sheet.
  dock: 7.8, type: 7.8, letter: .042, send: 9.6, hit: 10.2, check: 12.6,
  // The sheet changes its look twice. The logo joins the first.
  calm: 15.3, logo: 16.8, bold: 19.2,
  // The logo's dot leaves the paper and opens the app. The sheet drops into its folder, and the camera moves in.
  spark: 20.9, wait: 22.2, app: 24, file: 25.2, near: 25.2,
  // A plus adds the third reminder. After the test the map is clear again, and a payment ends the reminders.
  plus: 26.9, press: 27.6, grows: 27.7, test: 28.8, clear: 34.1, money: 34.8, stops: 35.7,
  // The camera moves away, the sheet comes back, folds and flies up to the fox.
  far: 36.6, back: 37.5, pdf: 39, fold: 39.7, launch: 40.8, home: 43.2,
} as const;
export type Cue = keyof typeof CUES;

/**
 * The map of the Automation page, box for box, in the app's own points from the card's corner. `shows` is when a box
 * appears. The light of the test stands still at `hit`, until the circle in the box is full and its icon has rung.
 */
export const MAP = {width: 361, height: 499, middle: 180.5, reach: 113, side: 106, circle: 14, fill: .4, ring: .3} as const;
export type MapIcon = 'folder' | 'before' | 'due' | 'overdue' | 'person' | 'group' | 'all' | 'check' | 'paid' | 'review' | 'mail';
export interface MapBox {icon: MapIcon; label: string; note?: string; column: -1 | 0 | 1; top: number; height: number; width: number; shows: number; hit?: number}
export const MAP_BOXES: readonly MapBox[] = [
  {icon: 'folder', label: 'Invoice folders', column: 0, top: 42, height: 47, width: 142, shows: 0},
  {icon: 'before', label: '3 days before', note: '09:00', column: -1, top: 109, height: 70, width: 106, shows: 26, hit: 29.4},
  {icon: 'due', label: 'Due today', note: '09:00', column: 0, top: 109, height: 70, width: 106, shows: 26.1, hit: 29.4},
  {icon: 'overdue', label: '7 days overdue', note: '09:00', column: 1, top: 109, height: 70, width: 106, shows: 27.75, hit: 29.4},
  {icon: 'person', label: 'Clients', column: -1, top: 218.5, height: 58, width: 106, shows: 26.4, hit: 31.2},
  {icon: 'group', label: 'Groups', column: 0, top: 218.5, height: 58, width: 106, shows: 26.45, hit: 31.2},
  {icon: 'all', label: 'All clients', column: 1, top: 218.5, height: 58, width: 106, shows: 26.5, hit: 31.2},
  {icon: 'check', label: 'Check payment & replies', column: 0, top: 296, height: 41, width: 187, shows: 26.7, hit: 32.4},
  {icon: 'paid', label: 'Paid in full', note: 'Stop', column: -1, top: 357, height: 94, width: 106, shows: 26.95, hit: 35.4},
  {icon: 'review', label: 'Needs review', note: 'Hold', column: 0, top: 357, height: 94, width: 106, shows: 27, },
  {icon: 'mail', label: 'Still due', note: 'Day 30', column: 1, top: 357, height: 94, width: 106, shows: 27.05, hit: 33.6},
];
/** The lines between two rows: from one box to three, or from three to one. `run` is when the light travels them, to one side if it says which. */
export interface MapWire {joins: boolean; top: number; bend: number; end: number; shows: number; run: readonly {from: number; to: number; side?: -1 | 1}[]}
export const MAP_WIRES: readonly MapWire[] = [
  {joins: false, top: 89, bend: 98.6, end: 109, shows: 25.9, run: [{from: 28.8, to: 29.4}]},
  {joins: true, top: 179, bend: 188.6, end: 198.6, shows: 26.2, run: [{from: 30.3, to: 30.75}]},
  {joins: false, top: 198.6, bend: 208.7, end: 218.5, shows: 26.35, run: [{from: 30.75, to: 31.2}]},
  {joins: true, top: 276.5, bend: 286.3, end: 296, shows: 26.6, run: [{from: 31.8, to: 32.4}]},
  {joins: false, top: 337, bend: 346.9, end: 357, shows: 26.85, run: [{from: 33, to: 33.6, side: 1}, {from: 34.8, to: 35.4, side: -1}]},
];

/** A made-up invoice with the owner's sample names. film.spec.ts checks that Vayad really reads the message this way. */
export const EXAMPLE = {
  message: 'New invoice for Dirk, 3 sessions at 4,500',
  sender: 'NasrinAI Software Development', client: 'Dirk', item: 'Services', detail: '3 sessions × 4,500.00', total: '13,500.00',
} as const;
