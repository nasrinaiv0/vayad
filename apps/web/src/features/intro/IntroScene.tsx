import {useEffect, useState, type CSSProperties} from 'react';
import {CHANNELS, ChannelMark} from './channels';
import './intro.css';

/** Time on screen before the hand-off, the reduced-motion version, and the exit (ms). */
const DURATION_MS = 2350;
const REDUCED_MS = 350;
const EXIT_MS = 240;

/**
 * The intro scene (lazy-loaded by Intro only when it will play). Vayad's opening, centred on Aries: the Vayad logo rises from depth as the backdrop, Aries pops in
 * front of it, then the channels Vayad reminds through zoom in one by one around them in a circle.
 * Once per session, any tap or key skips it, reduced motion shortens it, and Settings › Motion & sound
 * turns it off.
 */
export default function IntroScene({onDone}: {onDone: () => void}) {
  const [phase, setPhase] = useState<'playing' | 'leaving'>('playing');

  useEffect(() => {
    if (phase !== 'playing') return undefined;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const timer = window.setTimeout(() => setPhase('leaving'), reduced ? REDUCED_MS : DURATION_MS);
    const skip = (event: KeyboardEvent) => { event.preventDefault(); event.stopImmediatePropagation(); setPhase('leaving'); };
    window.addEventListener('keydown', skip, {capture:true, once:true});
    return () => { window.clearTimeout(timer); window.removeEventListener('keydown', skip, true); };
  }, [phase]);

  useEffect(() => {
    if (phase !== 'leaving') return undefined;
    const timer = window.setTimeout(onDone, EXIT_MS);
    return () => window.clearTimeout(timer);
  }, [phase, onDone]);

  // Skip on click, not pointerdown: the overlay stops taking pointer events while it fades, so a
  // pointerdown skip would let the same tap's click land on the app underneath.
  return <div className={'intro' + (phase === 'leaving' ? ' leaving' : '')} onClick={() => setPhase('leaving')}>
    <p className="visually-hidden" role="status">Opening Vayad</p>
    <div className="intro-stage" aria-hidden="true">
      <div className="intro-hero">
        <ul className="intro-orbit">
          {CHANNELS.map((channel, i) => <li key={channel.id} style={{'--i': i, '--n': CHANNELS.length} as CSSProperties}>
            <span className="intro-halo"/>
            <span className="intro-chip"><ChannelMark channel={channel} size={22}/></span>
          </li>)}
        </ul>
        <img className="intro-logo" src="/branding/original/stores/google-play-512.png" alt="" width={168} height={168} decoding="async"/>
        <img className="intro-mascot" src="./mascots/aries/assets/expressions/cheerful.webp" alt="" width={156} height={156} decoding="async"/>
      </div>
      <div className="intro-brand">
        <strong>Vayad</strong>
        <span>Invoices, minus the fuss.</span>
        <small>Tap anywhere to skip</small>
      </div>
    </div>
  </div>;
}
