import type {Motion} from '../../../src/mascot';

/** The fox shares the same motion cues across setup, the assistant and plan previews. */
export function Aries({motion = 'welcome', replay = 0, className = ''}: {motion?: Motion; replay?: number; className?: string}) {
  const working = ['invoice','think','concern'].includes(motion);
  return <div className={('aries ' + className).trim()} data-motion-cue={motion}>
    <img key={motion + replay} src={working ? '/fox/working.webp' : '/fox/welcome.webp'}
      width="640" height="640" alt="Aries, a red fox in a yellow and black hoodie"/>
  </div>;
}
