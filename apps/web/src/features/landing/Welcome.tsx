import {lazy, Suspense, useEffect, useState} from 'react';
import {BrandMark} from '../../components/ui/BrandMark';
import {navigate} from '../../lib/router';
import {PolicyLinks} from '../settings/PolicyLinks';
import {useGuestSpent} from './guestAllowance';
import {GuestAccess} from './GuestAccess';
import './welcome.css';

const GuestInvoiceSheet = lazy(() => import('./GuestInvoiceSheet'));

const flight = 'M32 230 C8 149 55 86 93 104 C134 123 92 163 70 122 C38 61 151 13 274 26 C406 40 469 32 488 156 C505 275 449 373 367 386 C227 411 75 393 32 230Z';

/** A blank paper illustration. It never reads a draft or displays client data. */
function InvoiceFlight() {
  return <div className="welcome-scene" aria-hidden="true" dir="ltr">
    <svg className="welcome-orbit" viewBox="0 0 520 420" fill="none">
      <path id="welcome-flight" d={flight} stroke="currentColor" strokeWidth="1.5" strokeDasharray="3 8" strokeLinecap="round"/>
      <g className="welcome-plane">
        <path d="M-24 -13 27 0 -17 15 -11 3Z" fill="#cf9514" transform="translate(1 4)"/>
        <path d="M-25 -15 27 0 -11 2Z" fill="#fff"/>
        <path d="M-11 2 27 0 -16 12Z" fill="#f5b91a"/>
        <path d="M-8 6 27 0 -15 18Z" fill="#fffdf2"/>
      </g>
    </svg>
    <div className="welcome-stack">
      <div className="welcome-sheet">
        <div className="paper-heading"><b>Invoice</b><BrandMark size={30}/></div>
        <div className="paper-details">
          <div>Bill to<i/></div>
          <div>Due date<i/></div>
        </div>
        <div className="paper-labels"><span>Description</span><span>Amount</span></div>
        <div className="paper-item"><i/><i/></div>
        <div className="paper-item"><i/><i/></div>
        <div className="paper-total"><b>Total</b><i/></div>
        <svg className="paper-signature" viewBox="0 0 100 29" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <path pathLength="1" d="M4 24C26 12 35 -3 26 4S8 30 27 19S38 7 36 13S27 25 45 14S43 24 53 18S61 10 62 14S77 13 95 7M30 26Q53 19 82 19"/>
        </svg>
      </div>
    </div>
    <img className="welcome-fox" src="/fox/working.webp" alt="" width="320" height="320" fetchPriority="high"/>
  </div>;
}

export function Welcome() {
  const spent = useGuestSpent();
  const [guest, setGuest] = useState<'choice'|'form'|null>(null);
  useEffect(() => {
    function sync() { if (!history.state?.vayadGuest) setGuest(null); }
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);
  function openGuest() {
    if (guest && history.state?.vayadGuest) return;
    history.pushState({vayadGuest:'choice'}, '');
    setGuest('choice');
  }
  function skip() {
    if (spent) return history.back();
    history.replaceState({vayadGuest:'form'}, '');
    setGuest('form');
  }
  return <div className="arrival welcome-page">
    <div className="welcome-frame">
      <div className="welcome-top">
        <div className="welcome-brand"><BrandMark size={40}/>Vayad</div>
      </div>
      <h1 className="welcome-title">Invoicing,<br/> minus the <span>fuss.<svg viewBox="0 0 160 18" aria-hidden="true">
        <path pathLength="1" d="M4 14Q61 0 155 10" stroke="currentColor" strokeWidth="7" strokeLinecap="round" fill="none"/>
      </svg></span></h1>
      <InvoiceFlight/>
      <div className="welcome-actions">
        <button type="button" className="welcome-action primary" onClick={() => navigate({view:'signin'})}>Sign in</button>
        <button type="button" className="welcome-action guest" onClick={openGuest}>{spent ? 'Review access' : 'Continue as guest'}</button>
        <button type="button" className="welcome-action browse" onClick={() => navigate({view:'templates'})}>Browse templates</button>
        <p>{spent ? 'Sign in to make another invoice.' : 'Download one Standard PDF without signing in.'}</p>
      </div>
      <PolicyLinks/>
      {guest === 'choice' && <GuestAccess skip={skip}/>}
      {guest === 'form' && <Suspense><GuestInvoiceSheet onClose={() => setGuest(null)}/></Suspense>}
    </div>
  </div>;
}
