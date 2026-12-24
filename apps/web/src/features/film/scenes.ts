/** What the introduction may say: only what Vayad does today. Anything a plan unlocks carries its tag. */
export type SceneId = 'open' | 'write' | 'style' | 'plan' | 'share';
export interface Scene {id: SceneId; title: string; text: string; seconds: number; premium?: true}

export const SCENES: readonly [Scene, Scene, Scene, Scene, Scene] = [
  {id: 'open', title: 'Meet Vayad', text: 'Write it, style it, share it.', seconds: 3.8},
  {id: 'write', title: 'Write it like a message', text: 'Aries turns one line into a draft. You check it before you use it.', seconds: 6.8},
  {id: 'style', title: 'Make it yours', text: 'Add your logo, or just your business name. Premium adds more designs.', seconds: 6.2},
  {id: 'plan', title: 'Plan every reminder', text: 'Choose when to remind and when to stop, then test the plan.', seconds: 6, premium: true},
  {id: 'share', title: 'Off it goes', text: 'Share a PDF that looks just like your screen.', seconds: 5.2},
];

/** A made-up invoice. film.spec.ts checks that Vayad really reads the message this way. */
export const EXAMPLE = {
  message: 'New invoice for Mira Studio, 3 sessions at 4,500',
  sender: 'Luna & Co.', client: 'Mira Studio', item: 'Services', detail: '3 sessions × 4,500.00', total: '13,500.00',
} as const;
