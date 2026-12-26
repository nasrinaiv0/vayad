/**
 * The soft pill that slides between the buttons of a group. It is one layer that fills the group, clipped to the
 * button it marks: clip-path keeps the corners round while the pill changes size, and nothing is laid out again.
 * The stylesheet owns its colour and timing (glide.css), so reduced motion switches the slide off there.
 */
type Attach = (layer: HTMLElement | null) => (() => void) | undefined;

const CHOSEN = '[aria-checked=true], [aria-pressed=true], [aria-current]';

/** The size before any transform, with its part of a pixel. offsetWidth is rounded, and three roundings add up to a pill beside its button. */
function sizeOf(element: Element) {
  const {width, height} = getComputedStyle(element);
  return {width: parseFloat(width), height: parseFloat(height)};
}

function place(layer: HTMLElement, group: HTMLElement, button: HTMLElement) {
  // A menu that scrolls is taller than its box, and the layer has to reach its last row.
  if (group.scrollHeight > group.clientHeight) layer.style.height = `${group.scrollHeight}px`;
  const gap = parseFloat(getComputedStyle(layer).getPropertyValue('--glide-gap')) || 0;
  const whole = sizeOf(layer), size = sizeOf(button), box = layer.getBoundingClientRect(), at = button.getBoundingClientRect();
  // From middle to middle: a pressed button shrinks around it, and a sheet that is opening scales everything alike.
  const scale = box.width / whole.width;
  const left = (at.left + at.width / 2 - box.left) / scale - size.width / 2, top = (at.top + at.height / 2 - box.top) / scale - size.height / 2;
  const sides = [top, whole.width - left - size.width, whole.height - top - size.height, left];
  const round = Math.max(0, parseFloat(getComputedStyle(button).borderTopLeftRadius) - gap);
  layer.style.clipPath = `inset(${sides.map(side => `${side + gap}px`).join(' ')} round ${round}px)`;
}

/** Puts the pill somewhere without a slide. */
function jump(layer: HTMLElement, group: HTMLElement, button: HTMLElement) {
  layer.style.transition = 'none';
  place(layer, group, button);
  layer.getBoundingClientRect(); // the browser takes this place in before motion is back on
  layer.style.transition = '';
}

/** Marks the button under the pointer, or else the one with keyboard focus. A lifted finger leaves nothing behind. */
export const followPointer: Attach = layer => {
  const group = layer?.parentElement;
  if (!layer || !group) return undefined;
  let pointed: HTMLElement | null = null;
  const show = () => {
    const button = pointed ?? group.querySelector<HTMLElement>(':scope > button:focus-visible');
    if (!button) { delete layer.dataset.on; return; }
    (getComputedStyle(layer).opacity === '0' ? jump : place)(layer, group, button);
    layer.dataset.on = '';
  };
  const point = ({type, target}: Event) => {
    pointed = type === 'pointerover' && target instanceof Element ? target.closest<HTMLElement>('button:enabled') : null;
    show();
  };
  const pointing = ['pointerover', 'pointerleave', 'pointercancel'], focusing = ['focusin', 'focusout'];
  pointing.forEach(type => group.addEventListener(type, point));
  focusing.forEach(type => group.addEventListener(type, show));
  return () => {
    pointing.forEach(type => group.removeEventListener(type, point));
    focusing.forEach(type => group.removeEventListener(type, show));
  };
};

/**
 * Slides from the old choice to the new one. At rest the chosen button wears its own colour, so the pill only
 * exists while it moves and never has to be kept in step with the layout.
 */
export const followChoice: Attach = layer => {
  const group = layer?.parentElement;
  if (!layer || !group) return undefined;
  const chosen = () => group.querySelector<HTMLElement>(CHOSEN);
  let last = chosen(), slide = 0;
  const land = () => { delete group.dataset.gliding; };
  const changed = new MutationObserver(() => {
    const from = last, next = last = chosen();
    if (next === from) return;
    const turn = ++slide;
    if (!next || !from || !group.contains(from)) { land(); return; }
    if (group.dataset.gliding === undefined) { jump(layer, group, from); group.dataset.gliding = ''; }
    place(layer, group, next);
    // Rejected when another choice turns the pill around; that slide lands instead.
    Promise.all(layer.getAnimations().map(animation => animation.finished)).then(() => { if (turn === slide) land(); }, () => undefined);
  });
  changed.observe(group, {subtree: true, childList: true, attributeFilter: ['aria-checked', 'aria-pressed', 'aria-current']});
  return () => { changed.disconnect(); land(); };
};
