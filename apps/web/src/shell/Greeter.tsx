import {useEffect, useState} from 'react';
import {BrandMark} from '../components/ui/BrandMark';
import {useGreeting, type Greeting} from '../lib/greeting';
import {useSavedProfile} from '../lib/profile';
import './greeter.css';

const RAYS = Array.from({length: 12}, (_, at) => at * 30);

/** Vayad's fox looks out of the sun, or out from under the moon, unless the business has its own logo. */
export function AccountFace({brand, synced}: {brand: boolean; synced: boolean}) {
  const night = useGreeting() === 'Good evening', logo = useSavedProfile()?.logo;
  if (brand) return <span className="profile-avatar brand" aria-hidden="true"><BrandMark size={34}/></span>;
  return <span className="profile-avatar" data-sky={logo ? undefined : night ? 'night' : 'day'} aria-hidden="true">
    {logo ? <img className="face-logo" src={logo} alt="" decoding="async"/> : <>
      <svg className="face-sky" viewBox="-28 -28 56 56">
        {!night && <g className="face-rays">{RAYS.map(turn => <path key={turn} d="M0-24.6V-26.4" transform={`rotate(${turn})`}/>)}</g>}
        <circle r="21"/>
        {night && <path className="face-moon" d="M1.6-19.6A5.6 5.6 0 1 0 4.9-11.4 6.6 6.6 0 0 1 1.6-19.6Z"/>}
      </svg>
      <span className="face-window"><img className="face-fox" src="/fox/face.webp" width="192" height="192" alt="" decoding="async"/></span>
    </>}
    {synced && <span className="profile-dot"/>}
  </span>;
}

/** The greeting comes first. Then its line tells what matters today, and it doesn't greet again on every page. */
const GREETING_MS = 3600;
let greeted: Greeting | null = null;

/** Without a name the greeting stands alone, above what the account is. */
export function Welcome({name, subtitle, today}: {name: string; subtitle: string; today: string}) {
  const greeting = useGreeting();
  const [done, setDone] = useState(greeted);
  useEffect(() => {
    if (greeted === greeting) return undefined;
    const timer = window.setTimeout(() => { greeted = greeting; setDone(greeting); }, GREETING_MS);
    return () => window.clearTimeout(timer);
  }, [greeting]);
  const line = done === greeting && today ? today : greeting;
  return <span className="profile-label">{name
    ? <><small key={line} className="profile-line">{line}</small><strong dir="auto">{name}</strong></>
    : <><strong>{greeting}</strong><small>{subtitle}</small></>}</span>;
}
