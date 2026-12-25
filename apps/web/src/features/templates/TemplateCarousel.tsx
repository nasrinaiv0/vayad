import {useState} from 'react';
import {Check, ChevronLeft, ChevronRight, LockKeyhole} from 'lucide-react';
import {ErrorState, Icon} from '../../components/ui/primitives';
import {Bone, LoadingRegion} from '../../components/ui/Skeletons';
import {usePremiumDesigns} from '../../lib/entitlement';
import {useDesignCollection} from '../design/collection';
import {PremiumInvoice, type PremiumContent} from '../design/PremiumInvoice';
import type {TemplateSpec} from '../design/spec';
import {choicesFor, indexOfDesign, isOwn, type Choice} from './choices';
import {StandardPage} from './StandardPage';
import {useCarousel} from './useCarousel';
import './templateCarousel.css';

export interface TemplateCarouselProps {
  /** The design in use now, or null for Standard. */
  current: TemplateSpec | null;
  /** What each page shows: the invoice being edited, or the gallery's sample. */
  content: PremiumContent;
  /** The owner pressed "Use this" on a design their plan includes. Null is the Standard invoice. */
  onUse: (design: TemplateSpec | null) => void;
  /** The owner pressed "Unlock with Premium". */
  onUnlock: () => void;
  /** The picture behind the design in use, as an object URL. */
  background?: string | null;
  /** Offers "Customise" under every design the plan includes. */
  onCustomise?: (design: TemplateSpec) => void;
  /** Offers "New invoice" under the design in use. */
  onStart?: () => void;
}

/** Invoice designs side by side: swipe or use the arrows, then "Use this". */
export function TemplateCarousel(props: TemplateCarouselProps) {
  const premium = usePremiumDesigns();
  const [attempt, setAttempt] = useState(0);
  const collection = useDesignCollection(attempt);
  if (collection.status === 'loading') return <CarouselSkeleton/>;
  return <>
    <DesignCarousel {...props} premium={premium} designs={collection.status === 'ready' ? collection.designs : []} start={props.current}/>
    {collection.status === 'unavailable' && <ErrorState message="More designs couldn’t load. Check your connection and try again." onRetry={() => setAttempt(n => n + 1)}/>}
  </>;
}

export function CarouselSkeleton() {
  return <LoadingRegion label="Loading templates" className="carousel carousel-loading">
    <div className="carousel-frame"><Bone w="38%" h={14}/><Bone w="60%" h={10}/><Bone h={10}/><Bone h={10}/><Bone w="46%" h={26}/></div>
    <Bone w={120} h={18}/><Bone w={150} h={44} r={999}/>
  </LoadingRegion>;
}

/** Pages this close to the middle are drawn. The others keep their place as blank paper. */
const NEAR = 2;

export function DesignCarousel({premium, designs, start, signedOut = false, current, content, background = null, onUse, onUnlock, onCustomise, onStart}: TemplateCarouselProps & {
  premium: boolean;
  designs: readonly TemplateSpec[];
  /** The design to open on. */
  start: TemplateSpec | null;
  /** Nobody is signed in: nothing is in use, and every button leads to sign-in. */
  signedOut?: boolean;
}) {
  // A design that was just replaced stays in the row for this visit, so a change can be taken back.
  const [first] = useState(current);
  const choices = choicesFor([current, first], designs);
  const {track, index, go, step, onScroll, onKeyDown} = useCarousel(choices.length, indexOfDesign(choices, start), start);
  const choice = choices[index] ?? choices[0];
  if (!choice) return null;
  const inUse = signedOut ? -1 : indexOfDesign(choices, current), used = index === inUse;
  const locked = choice.design !== null && !premium;
  function use() {
    if (!choice) return;
    onUse(choice.design);
    // The button makes way for "In use", so the keyboard goes back to the designs.
    track.current?.focus({preventScroll: true});
  }

  return <section className="carousel" aria-roledescription="carousel" aria-label="Invoice designs" onKeyDown={onKeyDown}>
    <div ref={track} className="carousel-track" tabIndex={0} role="group" aria-label="Designs. Use the arrow keys to move." onScroll={onScroll}>
      {choices.map((item, i) => <div key={item.key} className="carousel-page" role="group" aria-roledescription="slide" aria-label={`${item.name}, ${i + 1} of ${choices.length}`}
        aria-hidden={i !== index} data-locked={item.design !== null && !premium} onClick={i === index ? undefined : () => go(i)}>
        <div className={'carousel-frame' + (item.design ? '' : ' is-standard')} aria-hidden="true">
          {Math.abs(i - index) <= NEAR && <Page choice={item} content={content} background={i === inUse ? background : null}/>}
        </div></div>)}
    </div>
    <div className="carousel-caption">
      <button type="button" className="icon-button carousel-arrow" aria-label="Previous design" aria-disabled={index === 0 || undefined} onClick={() => step(-1)}><Icon as={ChevronLeft} size={22}/></button>
      <p aria-live="polite"><strong>{choice.name}</strong>
        <span>{index + 1} of {choices.length}{used ? <> · <Icon as={Check} size={14}/>In use</> : locked ? <> · <Icon as={LockKeyhole} size={13}/>Premium</> : null}</span></p>
      <button type="button" className="icon-button carousel-arrow" aria-label="Next design" aria-disabled={index === choices.length - 1 || undefined} onClick={() => step(1)}><Icon as={ChevronRight} size={22}/></button>
    </div>
    <div className="carousel-actions">
      {locked ? <button type="button" className="button primary" onClick={onUnlock}><Icon as={LockKeyhole} size={16}/>{signedOut ? 'Sign in to see plans' : 'Unlock with Premium'}</button> : <>
        {choice.design && onCustomise && <button type="button" className={'button ' + (used ? 'primary' : 'secondary')} onClick={() => choice.design && onCustomise(choice.design)}>Customise</button>}
        {!used && <button type="button" className="button primary" onClick={use}>{signedOut ? 'Sign in to use this' : 'Use this'}</button>}
        {used && onStart && <button type="button" className={'button ' + (choice.design && onCustomise ? 'secondary' : 'primary')} onClick={onStart}>New invoice</button>}
      </>}
    </div>
    {!used && !signedOut && premium && current && isOwn(choices[inUse] ?? choice) &&
      <p className="fine-print carousel-note">Replaces your own design, {current.name}.</p>}
  </section>;
}

function Page({choice, content, background}: {choice: Choice; content: PremiumContent; background: string | null}) {
  return choice.design
    ? <PremiumInvoice design={choice.design} content={content} background={background}/>
    : <StandardPage content={content}/>;
}
