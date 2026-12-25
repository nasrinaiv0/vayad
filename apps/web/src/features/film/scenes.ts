/** What the introduction may say: only what Vayad does today. Anything a plan unlocks carries its tag. */
export type SceneId = 'open' | 'write' | 'style' | 'plan' | 'share';
export interface Scene {id: SceneId; title: string; text: string; seconds: number; premium?: true}

export const SCENES: readonly [Scene, Scene, Scene, Scene, Scene] = [
  {id: 'open', title: 'Meet Vayad', text: 'Write it, style it, share it.', seconds: 3.8},
  {id: 'write', title: 'Write it like a message', text: 'Aries turns one line into a draft. You check it before you use it.', seconds: 6.8},
  {id: 'style', title: 'Make it yours', text: 'Add your logo, or just your business name. Premium adds more designs.', seconds: 6.2},
  {id: 'plan', title: 'Plan every reminder', text: 'Choose when to remind and when to stop, then test the plan.', seconds: 9.2, premium: true},
  {id: 'share', title: 'Off it goes', text: 'Share a PDF that looks just like your screen.', seconds: 5.2},
];

/**
 * The plan scene's clock, in seconds from its start, and its measures, in the stage's units (36 across, 42 down).
 * Two steps are there, the plus adds a third, and the preview runs. At each circle the light stops, the circle fills
 * in `fill` seconds and its icon follows `settle` seconds after the light came. The money arrives before the last
 * step, so that step is cancelled. The iPhone app uses the same numbers.
 */
export const PLAN = {
  line: .5, plus: 1, press: 1.55, grows: 1.75, preview: 2.65, money: 5.75, cancels: 7.5,
  fill: .4, settle: .26, ring: .42,
  x: 16.8, radius: 1.7, light: .75, pill: 3.2,
} as const;

/** The circles on the plan's line, from the top. The light leaves for one at `run[0]` and stands still at it at `run[1]`. */
export interface PlanStop {id: 'before' | 'due' | 'paid' | 'after'; y: number; label: string; when: string; shows: number; run?: readonly [number, number]}
export const PLAN_STOPS: readonly [PlanStop, PlanStop, PlanStop, PlanStop] = [
  {id: 'before', y: 11, label: '3 days before', when: '25 February', shows: .65, run: [2.85, 3.45]},
  {id: 'due', y: 19, label: 'On the due date', when: '28 February', shows: .8, run: [4.4, 5.05]},
  {id: 'paid', y: 27, label: 'Paid in full', when: '4 March', shows: 5.85, run: [6.1, 6.75]},
  {id: 'after', y: 35, label: '7 days after', when: '7 March', shows: 2.25},
];

/** A made-up invoice. film.spec.ts checks that Vayad really reads the message this way. */
export const EXAMPLE = {
  message: 'New invoice for Mira Studio, 3 sessions at 4,500',
  sender: 'Luna & Co.', client: 'Mira Studio', item: 'Services', detail: '3 sessions × 4,500.00', total: '13,500.00',
} as const;
