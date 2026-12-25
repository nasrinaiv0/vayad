import type {PremiumContent} from '../design/PremiumInvoice';
import type {TemplateSpec} from '../design/spec';

export interface TemplateCarouselProps {
  /** The design in use now, or null for Standard. */
  current: TemplateSpec | null;
  /** What each page shows: the invoice being edited, or the gallery's sample. */
  content: PremiumContent;
  /** The owner pressed "Use this" on a design their plan includes. Null is the Standard invoice. */
  onUse: (design: TemplateSpec | null) => void;
  /** The owner pressed "Unlock with Premium". */
  onUnlock: () => void;
}

/** Invoice designs side by side: swipe or use the arrows, then "Use this". */
export function TemplateCarousel({current}: TemplateCarouselProps) {
  return <p>{current?.name ?? 'Standard'}</p>;
}
