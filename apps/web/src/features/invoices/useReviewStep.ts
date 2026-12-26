import {useLayoutEffect, useRef} from 'react';
import {previousView, useHash} from '../../lib/router';

const EDITOR = '#invoices/new', REVIEW = EDITOR + '?step=review';
const go = (state: unknown, hash: string, how: 'pushState' | 'replaceState') => {
  history[how](state, '', hash);
  window.dispatchEvent(new PopStateEvent('popstate'));
};
/** A phone held sideways scrolls the whole document instead of the page inside it. */
const scrollers = () => [document.querySelector('.content'), document.scrollingElement].filter(item => item !== null);

/**
 * The review has its own address, so Back in the header, the phone's Back and a reload all do what people expect.
 * The invoice stays open underneath: coming back puts it where it was, with the focus on Review.
 */
export function useReviewStep() {
  const reviewing = useHash().toLowerCase() === REVIEW;
  const left = useRef<number[] | null>(null);
  const was = useRef(reviewing);

  useLayoutEffect(() => {
    if (was.current === reviewing) return;
    was.current = reviewing;
    const places = left.current;
    if (reviewing) scrollers().forEach(item => item.scrollTo({top: 0, behavior: 'instant'}));
    else if (places) scrollers().forEach((item, i) => item.scrollTo({top: places[i] ?? 0, behavior: 'instant'}));
    // Right after a reload the total isn't there yet, and Review waits for it. Then the focus goes to the invoice itself.
    const target = reviewing ? document.querySelector<HTMLElement>('.review-page')
      : document.querySelector<HTMLElement>('[data-review]:enabled') ?? document.querySelector<HTMLElement>('.editor');
    target?.focus({preventScroll: true});
  }, [reviewing]);

  return {
    reviewing,
    openReview() {
      left.current = scrollers().map(item => item.scrollTop);
      if (!reviewing) go({vayadFrom: 'invoice-editor', destination: REVIEW}, REVIEW, 'pushState');
    },
    closeReview() {
      if (!reviewing) return;
      if (previousView() === 'invoice-editor') history.back();
      else go(null, EDITOR, 'replaceState');
    },
  };
}
