import {useSyncExternalStore} from 'react';

/** The hours at which the greeting changes, on the clock of the person's own device. */
const MORNING = 5, AFTERNOON = 12, EVENING = 18;
const HOUR_MS = 3_600_000;

export type Greeting = 'Good morning' | 'Good afternoon' | 'Good evening';
export function greetingAt(hour: number): Greeting {
  if (hour >= MORNING && hour < AFTERNOON) return 'Good morning';
  return hour >= AFTERNOON && hour < EVENING ? 'Good afternoon' : 'Good evening';
}

const read = () => greetingAt(new Date().getHours());
/** Looks again when the hour changes, and when a person comes back to a page or app that slept. */
function subscribe(changed: () => void): () => void {
  let timer = 0;
  const next = () => { timer = window.setTimeout(() => { changed(); next(); }, HOUR_MS - Date.now() % HOUR_MS + 50); };
  const back = () => { if (!document.hidden) { window.clearTimeout(timer); changed(); next(); } };
  next();
  document.addEventListener('visibilitychange', back);
  return () => { window.clearTimeout(timer); document.removeEventListener('visibilitychange', back); };
}
export const useGreeting = (): Greeting => useSyncExternalStore(subscribe, read);

/** What to call someone: the first of their names. Nothing for an email address, which isn't a name. */
export function firstName(...names: readonly unknown[]): string {
  const name = names.find((one): one is string => typeof one === 'string' && one.trim() !== '' && !one.includes('@'));
  return name?.trim().split(/\s+/)[0] ?? '';
}
