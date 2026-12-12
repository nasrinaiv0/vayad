import {useState} from 'react';
import {ArrowLeft, ArrowRight, ArrowUpRight, FilePenLine, Layers, Workflow, type LucideIcon} from 'lucide-react';
import {SignInForm} from '../account/AccountDialog';
import {privateStorageConfigured} from '../account/privateWorkspace';
import {PolicyLinks} from '../settings/Policies';
import {navigate} from '../../lib/router';
import './landing.css';

const actions: Array<[string, LucideIcon, string, string]> = [
  ['#templates', Layers, 'Make it yours', 'Browse designs and preview your invoice on paper.'],
  ['#invoices/new', FilePenLine, 'Check every line', 'Review items, discounts and taxes before you print.'],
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
      <a className="wordmark" href="#start"><img src="/branding/original/stores/google-play-512.png" alt="" width="40" height="40"/>Vayad</a>
      {signIn ? <a className="arrival-back" href="#start"><ArrowLeft size={17}/>Back</a> :
        <nav aria-label="Explore">
          <a className="arrival-nav" href="#templates">Templates</a>
          <a className="arrival-nav" href="#automation">Automation</a>
          <a className="arrival-nav" href="#help">Help</a>
          <a className="arrival-enter" href={signedIn || !privateStorageConfigured ? '#home' : '#signin'}>
            {signedIn || !privateStorageConfigured ? 'Open workspace' : 'Sign in'}<ArrowUpRight size={18}/>
          </a>
        </nav>}
    </header>
    {signIn ? <section className="access-main">
      <div className="access-panel">
        <img className="access-aries" width="90" height="90" alt="" src="/mascots/aries/assets/expressions/happy.webp"/>
        <h1>Sign in to Vayad</h1>
        {privateStorageConfigured ? <SignInForm busy={busy} setBusy={setBusy} onExit={() => navigate({view:'home'}, {replace:true})} onBack={null}/>
          : <p role="status">Sign-in is unavailable here. You can still work on a draft on this device.</p>}
      </div>
      <a className="arrival-back" href="#home">Continue as a guest <ArrowRight size={17}/></a>
    </section> : <>
      <section className="arrival-hero">
        <div className="arrival-copy">
          <h1>Invoicing,<br/>minus the <span>fuss.<svg viewBox="0 0 200 23" preserveAspectRatio="none" aria-hidden="true">
            <path d="M3 16Q81 -6 197 11L193 20Q115 9 6 23Z" fill="currentColor"/>
          </svg></span></h1>
          <p>Turn your work into a polished invoice. Add your client, check the totals and save a PDF in one place.</p>
          <div className="arrival-actions">
            <button type="button" onClick={onNewInvoice}>Create an invoice <ArrowRight size={20}/></button>
            <a href="#templates">Browse templates</a>
          </div>
          <small>Start a draft without an account.</small>
        </div>
        <ExampleInvoice/>
      </section>
      <section aria-labelledby="arrival-tools" className="arrival-tools">
        <h2 id="arrival-tools" className="visually-hidden">Your invoices, organised</h2>
        {actions.map(([href, Icon, title, body]) => <a key={title} href={href}>
          <span><Icon size={22} strokeWidth={1.85}/></span>
          <div><h3>{title} <ArrowUpRight size={16}/></h3><p>{body}</p></div>
        </a>)}
      </section>
      <footer className="arrival-foot"><a href="#home">{signedIn?'Open workspace':'Open guest workspace'} <ArrowRight size={16}/></a><PolicyLinks/></footer>
    </>}
  </div>;
}
