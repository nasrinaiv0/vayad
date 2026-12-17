import {useState} from 'react';
import {Pause, Play} from 'lucide-react';
import {BrandMark} from '../../components/ui/BrandMark';
import {navigate} from '../../lib/router';
import {PolicyLinks} from '../settings/Policies';
import './welcome.css';

const flight = 'M32 230 C8 149 55 86 93 104 C134 123 92 163 70 122 C38 61 151 13 274 26 C406 40 469 32 488 156 C505 275 449 373 367 386 C227 411 75 393 32 230Z';

/** A fictional, decorative document. It never reads an invoice or represents a sent message. */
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
        <div className="sample-row"><b className="sample-studio"><i/>Forma Studio</b><span className="sample-draft">Sample draft</span></div>
        <div className="sample-row sample-name"><b>Invoice</b><span># 0042</span></div>
        <div className="sample-row sample-to">
          <div><small>Bill to</small><b>Haven Coffee</b></div>
          <div><small>Due date</small><b>20 Jan 2027</b></div>
        </div>
        <div className="sample-row sample-label"><small>Description</small><small>Amount</small></div>
        <div className="sample-row sample-line"><span>Brand identity</span><b>₱12,000</b></div>
        <div className="sample-row sample-line"><span>Menu design</span><b>₱3,500</b></div>
        <div className="sample-row sample-total"><b>Total</b><b>₱15,500</b></div>
        <svg className="sample-signature" viewBox="0 0 100 29" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <path pathLength="1" d="M4 24C26 12 35 -3 26 4S8 30 27 19S38 7 36 13S27 25 45 14S43 24 53 18S61 10 62 14S77 13 95 7M30 26Q53 19 82 19"/>
        </svg>
      </div>
    </div>
    <img className="welcome-fox" src="/fox/working.webp" alt="" width="320" height="320" fetchPriority="high"/>
    <svg className="welcome-sparks" viewBox="0 0 520 420" fill="currentColor">
      <path d="M79 188Q82 205 96 207Q82 209 79 227Q76 209 62 207Q76 205 79 188Z"/>
      <path d="M100 176Q101 185 109 187Q101 188 100 198Q98 188 91 187Q98 185 100 176Z"/>
      <path d="M462 258Q464 271 476 273Q464 275 462 289Q460 275 448 273Q460 271 462 258Z"/>
    </svg>
  </div>;
}

export function Welcome() {
  const [paused, setPaused] = useState(false);
  return <div className="arrival welcome-page" data-paused={paused}>
    <div className="welcome-light" aria-hidden="true"/>
    <div className="welcome-frame">
      <div className="welcome-top">
        <div className="welcome-brand"><BrandMark size={34}/>Vayad</div>
        <button type="button" className="icon-button welcome-motion" aria-label={paused ? 'Play animation' : 'Pause animation'}
          onClick={() => setPaused(value => !value)}>{paused ? <Play size={17}/> : <Pause size={17}/>}</button>
      </div>
      <h1 className="welcome-title">Invoicing,<br/> minus the <span>fuss.<svg viewBox="0 0 160 18" aria-hidden="true">
        <path pathLength="1" d="M4 14Q61 0 155 10" stroke="currentColor" strokeWidth="7" strokeLinecap="round" fill="none"/>
      </svg></span></h1>
      <InvoiceFlight/>
      <div className="welcome-actions">
        <button type="button" className="welcome-action create" onClick={() => navigate({view:'invoice-editor'}, {local:true})}>Create an invoice</button>
        <button type="button" className="welcome-action browse" onClick={() => navigate({view:'templates'}, {local:true})}>Browse templates</button>
        <button type="button" className="welcome-action login" onClick={() => navigate({view:'signin'})}>Sign in</button>
        <p>No account needed for local drafts</p>
      </div>
      <PolicyLinks/>
    </div>
  </div>;
}
