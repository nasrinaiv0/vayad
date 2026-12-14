import {useState} from 'react';
import {FilePenLine, Layers, Workflow, type LucideIcon} from 'lucide-react';
import {BrandMark} from '../../components/ui/BrandMark';
import {Icon} from '../../components/ui/primitives';
import {SignInForm} from '../account/AccountDialog';
import {privateStorageConfigured} from '../account/privateWorkspace';
import {PolicyLinks} from '../settings/Policies';
import {navigate} from '../../lib/router';
import './landing.css';

const actions: Array<[string, LucideIcon, string, string]> = [
  ['#templates', Layers, 'Compare templates', 'Start an invoice and plan when to email it.'],
  ['#invoices/new', FilePenLine, 'Review a draft', 'Check line items, discounts and taxes before printing.'],
  ['#automation', Workflow, 'Plan follow-ups', 'Test a reminder schedule without emailing a client.'],
];

function ExampleInvoice() {
  return <figure className="sample-stage" aria-label="Example invoice draft for design work with Aries, the Vayad mascot">
    <div className="sample-art" aria-hidden="true">
      <div className="sample-backing"/>
      <div className="sample-sheet">
        <div className="sample-brand"><span><i/>Forma Studio</span><small>Sample draft</small></div>
        <div className="sample-heading">Invoice <span># 0042</span></div>
        <div className="sample-meta"><span>Bill to<b>Haven Coffee</b></span><span>Due date<b>20 Jan 2027</b></span></div>
        <div className="sample-line"><span>Description</span><span>Amount</span></div>
        <div className="sample-line"><span>Brand identity</span><b>₱12,000</b></div>
        <div className="sample-line"><span>Menu design</span><b>₱3,500</b></div>
        <div className="sample-total">Total <b>₱15,500</b></div>
        <span className="sample-thanks">Thank you!</span>
      </div>
      <svg className="sample-rays" viewBox="0 0 90 84" fill="none" stroke="currentColor" strokeWidth="6" strokeLinecap="round">
        <path d="M12 42 5 10M35 52 58 15M52 72 83 60"/>
      </svg>
      <svg className="sample-spark" viewBox="0 0 58 65" fill="currentColor">
        <path d="M22 9Q23 36 44 37Q24 40 22 64Q19 40 0 37Q19 34 22 9M47 0Q48 12 58 14Q48 16 47 28Q45 16 35 14Q46 12 47 0"/>
      </svg>
      <img src="/mascots/aries/assets/expressions/cheerful.webp" alt="" width="320" height="320" fetchPriority="high"/>
    </div>
  </figure>;
}

export function Landing({signIn, signedIn, onNewInvoice}: {signIn:boolean; signedIn:boolean; onNewInvoice:() => void}) {
  const [busy, setBusy] = useState(false);
  return <div className={'arrival' + (signIn ? ' access' : '')}>
    <header className="arrival-head">
      <a className="wordmark" href="#start"><BrandMark size={40}/>Vayad</a>
      {signIn ? <a className="arrival-back" href="#start">Back</a> :
        <nav aria-label="Explore">
          <a className="arrival-nav" href="#templates">Templates</a>
          <a className="arrival-nav" href="#automation">Automation</a>
          <a className="arrival-nav" href="#help">Help</a>
          <a className="arrival-enter" href={signedIn || !privateStorageConfigured ? '#home' : '#signin'}>
            {signedIn || !privateStorageConfigured ? 'Open workspace' : 'Sign in'}
          </a>
        </nav>}
    </header>
    {signIn ? <section className="access-main">
      <div className="access-panel">
        <div className="access-art" aria-hidden="true">
          <div className="access-sky">
            <svg className="access-flight" viewBox="0 0 400 340" fill="none">
              <path className="flight-trail" d="M8 164Q17 85 100 87C174 87 175 20 134 30S114 99 197 96Q262 94 305 50" stroke="currentColor" strokeLinecap="round" strokeDasharray="3 7" strokeWidth="2"/>
              <g className="access-plane">
                <path fill="#b19121" d="M309 49 367 26 346 84 333 62Z"/>
                <path fill="#fff" d="M305 43 365 20 323 53Z"/>
                <path fill="#fff" d="M365 20 343 79 328 58Z"/>
              </g>
              <path fill="currentColor" d="M66 175q1 14 13 15-12 1-13 16-2-15-14-16 12-1 14-15m268-60q1 19 17 20-16 1-17 19-2-18-17-19 15-1 17-20m-16 44q1 9 8 10-7 1-8 9-1-8-8-9 7-1 8-10"/>
            </svg>
            <img className="access-aries" width="320" height="320" alt="" src="/mascots/aries/assets/expressions/happy.webp"/>
          </div>
        </div>
        <div className="access-form">
          <h1>Sign in to Vayad</h1>
          {privateStorageConfigured ? <SignInForm busy={busy} setBusy={setBusy} onExit={() => navigate({view:'home'}, {replace:true})} onBack={null}/>
            : <p role="status">Sign-in is unavailable here. You can still work on a draft on this device.</p>}
          <a className="arrival-back" href="#home">Continue as a guest</a>
        </div>
      </div>
    </section> : <>
      <section className="arrival-hero">
        <div className="arrival-copy">
          <h1>Invoicing,<br/>minus the <span>fuss.<svg viewBox="0 0 200 23" preserveAspectRatio="none" aria-hidden="true">
            <path d="M3 16Q81 -6 197 11L193 20Q115 9 6 23Z" fill="currentColor"/>
          </svg></span></h1>
          <p>Choose a design, add your client and review the totals. Preview when a follow-up email would go out.</p>
          <div className="arrival-actions">
            <button type="button" onClick={onNewInvoice}>Create an invoice</button>
            <a href="#templates">Browse templates</a>
          </div>
          {!signedIn && <small>No account needed · <a href="#home">Open guest workspace</a></small>}
        </div>
        {/* The illustration takes whatever height is left, so the page stays one screen. */}
        <div className="sample-slot"><ExampleInvoice/></div>
      </section>
      <section aria-labelledby="arrival-tools" className="arrival-tools">
        <h2 id="arrival-tools" className="visually-hidden">Your invoices, organised</h2>
        {actions.map(([href, glyph, title, body]) => <a key={title} href={href}>
          <span><Icon as={glyph} size={22}/></span>
          <div><h3>{title}</h3><p>{body}</p></div>
        </a>)}
      </section>
      <footer className="arrival-foot"><PolicyLinks/></footer>
    </>}
  </div>;
}
