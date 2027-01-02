/** Where the focus was, on the page or in one sheet. The element may be gone by the time this is needed, so it keeps what stood around it, nearest first. */
interface Place {scope: HTMLElement; held: HTMLElement; above: readonly HTMLElement[]; before: readonly HTMLElement[]}

const CONTROLS = 'a[href], button, input, select, textarea, summary, [tabindex]';
/** Time for the page to give the focus a place of its own first. */
const WAIT_MS = 100;

const controls = (inside: HTMLElement) => [...inside.querySelectorAll<HTMLElement>(CONTROLS)];
const scopeOf = (element: Element): HTMLElement => element.closest<HTMLElement>('dialog') ?? document.body;
const shut = (scope: HTMLElement) => !scope.isConnected || scope instanceof HTMLDialogElement && !scope.open;
/** On a touch screen the focus on a text field would open the keyboard, which nobody asked for. */
const opensKeyboard = (element: HTMLElement) => element.matches('input, textarea') && !matchMedia('(pointer: fine)').matches;
const usable = (element: HTMLElement) => element.tabIndex >= 0 && !element.matches(':disabled') && !element.closest('[inert]')
  && element.getClientRects().length > 0 && !opensKeyboard(element);

function placeOf(held: HTMLElement): Place {
  const scope = scopeOf(held), all = controls(scope), above: HTMLElement[] = [];
  for (let up = held.parentElement; up && up !== document.body; up = up.parentElement) above.push(up);
  return {scope, held, above, before: all.slice(0, Math.max(0, all.indexOf(held))).reverse()};
}

/** The same element once it can be used again. When it has gone: what now stands where it was. Null while that isn't there yet. */
function nearest({held, above, before}: Place): HTMLElement | null {
  if (held.isConnected) return usable(held) ? held : null;
  const last = before.find(one => one.isConnected);
  for (const home of above) {
    if (!home.isConnected) continue;
    if (home.matches('main[tabindex]')) return home;
    if (home.matches('[aria-busy=true]') || home.querySelector('[aria-busy=true]')) return null;
    const inside = controls(home).filter(usable);
    const next = inside.find(one => one.hasAttribute('data-autofocus'))
      ?? inside.find(one => !last || (last.compareDocumentPosition(one) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0) ?? inside.at(-1);
    // A new workspace replaces the sign-in form. Restoring focus to its first link
    // would uncover "Skip to content" over the avatar. Go to the link's destination.
    if (next?.matches('a.skip[href="#content"]')) return home.querySelector<HTMLElement>('main#content[tabindex]');
    if (next) return next;
  }
  return null;
}

/**
 * A button that is removed, or switched off while it works, takes the focus with it, and a keyboard or a screen reader
 * starts again at the top of the page. This gives the focus back to the button, or to what stands in its place.
 */
export function keepFocus(): void {
  /** The page first, then each open sheet. */
  let places: readonly Place[] = [];
  let timer = 0;
  const nowhere = () => !document.activeElement || document.activeElement === document.body;

  function restore() {
    timer = 0;
    if (!nowhere()) return;
    places = places.filter(({scope}) => !shut(scope));
    const place = places.at(-1);
    if (place) nearest(place)?.focus({preventScroll: document.documentElement.hasAttribute('data-pointer')});
  }
  document.addEventListener('focusin', ({target}) => {
    if (!(target instanceof HTMLElement)) return;
    const place = placeOf(target), at = places.findIndex(({scope}) => scope === place.scope);
    places = [...(at < 0 ? places : places.slice(0, at)), place];
  });
  // Whoever taps an empty place wants to leave the button.
  document.addEventListener('pointerdown', ({target}) => {
    if (target instanceof Element) places = places.filter(({scope}) => scope !== scopeOf(target));
  }, true);
  new MutationObserver(() => {
    if (!timer && places.length && nowhere()) timer = window.setTimeout(restore, WAIT_MS);
  }).observe(document.body, {subtree: true, childList: true, attributes: true, attributeFilter: ['disabled', 'inert', 'open', 'aria-busy']});
}
