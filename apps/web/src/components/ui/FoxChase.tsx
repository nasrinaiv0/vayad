import {Fox} from './Fox';
import './fox-chase.css';

type Moment = 'hero' | 'plan' | 'share' | 'success' | 'setup' | 'import';

/** Eight separate footfall poses follow a folded plane around the hero. No user data is rendered here. */
export function FoxChase({moment, className=''}:{moment:Moment; className?:string}) {
  return <div className={('fox-chase '+className).trim()} data-moment={moment} aria-hidden="true">
    <div className="fox-walk"><span className="fox-footfall"/></div>
    <Fox className="fox-wave" pose="welcome" size={moment === 'setup' ? 170 : 96}/>
    <span className="fox-trace"/><span className="fox-trace"/>
    <svg className="fox-glider" viewBox="0 0 68 56" fill="none">
      <path fill="#c09315" d="M5 14 66 3 39 52 28 30 20 39 17 23Z"/>
      <path fill="#fff" d="M2 12 66 3 19 24Z"/>
      <path fill="#ffdd54" d="M19 24 66 3 23 31 20 39Z"/>
      <path fill="#fffdf1" d="M23 30 66 3 39 49Z"/>
    </svg>
  </div>;
}
