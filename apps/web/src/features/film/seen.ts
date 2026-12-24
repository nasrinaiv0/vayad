const SEEN_KEY = 'vayad.film.seen';
let seenThisLoad = false;

/** Plays once per device. Someone who turned the startup animation off has already chosen not to see it. */
export function filmDue(wanted: boolean): boolean {
  if (seenThisLoad || !wanted) return false;
  try { return localStorage.getItem(SEEN_KEY) !== '1'; } catch { return true; }
}

/** Called once the film is really on screen, so a failed download leaves it for the next visit. */
export function rememberFilm() {
  seenThisLoad = true;
  try { localStorage.setItem(SEEN_KEY, '1'); } catch { /* the in-memory flag still covers this visit */ }
}
