import {useLayoutEffect, useRef, type CSSProperties} from 'react';
import {BrandMark} from '../../components/ui/BrandMark';
import {DispatchMark} from '../../components/ui/DispatchMark';
import {AppScreen} from './AppScreen';
import {FOX} from './fox';
import {Leaf, Tick} from './Leaf';
import {CAMERA, DESK, FLIGHT, HOME, PLANE, SHEET, thing, travel, view} from './routes';
import {CUES, EXAMPLE} from './scenes';

/** Scraps of paper in the dark. Standing still, they show how far and how fast the camera moves. Place, depth, turn. */
const SCRAPS = [[-2, 6, -46, 20], [35, 2, -30, -35], [4, 26, -60, 60], [31, 30, -20, 12], [-6, 40, -34, -20], [22, 44, -52, 45], [39, 50, -38, 70],
  [7, 54, 14, -50], [29, 60, 20, 25], [-3, 68, -48, 33], [37, 74, -26, -15], [2, 88, -36, 50], [26, 96, -58, -28], [40, 98, -44, 8], [-8, 104, -30, -65]] as const;

/** The message bar, with the example typed one letter at a time. */
function MessageBar() {
  return <div className="film-bar">
    <span className="film-typed">{Array.from(EXAMPLE.message, (letter, at) => <span key={at} style={{animationDelay: `${(CUES.type + at * CUES.letter).toFixed(3)}s`}}>{letter}</span>)}</span>
    <span className="film-send"><DispatchMark mode="plane"/></span>
  </div>;
}

/** Every cue as a time the stylesheet can use: `var(--send)`. */
const TIMES = Object.fromEntries(Object.entries(CUES).map(([name, at]) => ['--' + name, `${at}s`])) as CSSProperties;

/**
 * One world and one camera. The fox stands at its top, the desk with the sheet lies far below, and Vayad's plane leads
 * the way down and back up. Nothing is ever cut. All of it is decoration, described by the scene's text, and shows a
 * made-up invoice.
 */
export function FilmStage() {
  const world = useRef<HTMLDivElement>(null), sheet = useRef<HTMLDivElement>(null), flight = useRef<HTMLDivElement>(null);
  const plane = useRef<HTMLSpanElement>(null), home = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const ways = [[world, CAMERA, view], [sheet, SHEET, thing], [flight, FLIGHT, thing], [plane, PLANE, thing], [home, HOME, thing]] as const;
    const motions = ways.flatMap(([part, route, how]) => part.current ? [travel(part.current, route, how)] : []);
    return () => { for (const motion of motions) motion.cancel(); };
  }, []);
  return <div className="film-set" data-clock aria-hidden="true" dir="ltr" style={TIMES}>
    <div className="film-sway"><div className="film-world" ref={world}>
      {SCRAPS.map(([x, y, z, turn], at) => <i key={at} className="film-scrap" style={{transform: `translate3d(${x}em, ${y}em, ${z}em) rotate(${turn}deg)`}}/>)}
      <div className="film-hill">
        <i className="film-floor"/>
        <div className="film-hop"><div data-free><img className="film-fox" src={FOX} width="640" height="640" alt="" decoding="sync"/></div></div>
      </div>
      <span className="film-plane" ref={plane}><BrandMark size={96}/></span>
      <div className="film-desk" style={{top: `${DESK}em`}}>
        <div className="film-flight" ref={flight}><div className="film-rig" ref={sheet}>
          <div className="film-sheet"><Leaf look="plain"/><Leaf look="calm"/><Leaf look="bold"/>
            <span className="film-due">Not paid yet</span><span className="film-paid"><Tick/>Paid</span>
          </div>
          <div className="film-fold">
            <div className="fold-half"><Leaf look="bold"/></div>
            <div className="fold-half"><Leaf look="bold"/></div>
          </div>
        </div></div>
        <div className="film-front"><MessageBar/><i className="film-spark"/><AppScreen/><span className="film-pdf">PDF<Tick/></span></div>
      </div>
      <span className="film-plane film-landed" ref={home}><BrandMark size={96}/></span>
    </div></div>
  </div>;
}
