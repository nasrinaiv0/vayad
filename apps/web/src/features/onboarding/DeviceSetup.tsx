import {useState} from 'react';
import {BackButton} from '../../components/ui/PageBar';
import {Glide} from '../../components/ui/Glide';
import {Icon} from '../../components/ui/primitives';
import {FoxChase} from '../../components/ui/FoxChase';
import {currencies} from '../../lib/markets';
import {PAYMENT_TERMS, usePreferences} from '../../lib/preferences';
import {blankDraft, useDraft} from '../../lib/draft';
import {StepGuide} from './StepGuide';
import {SetupProgress} from '../account/SignInCelebration';
import {StepHeading} from './steps';
import './onboarding.css';

const steps = ['sender','invoice','ready'] as const;

/** Personal setup uses device settings only. No business profile, upload or design request. */
export function DeviceSetup({onClose, onStart}:{onClose:()=>void;onStart:()=>void}) {
  const [index,setIndex]=useState(0);
  const [prefs,setPref]=usePreferences();
  const {draftSender,saveDraftSender,dirty,replace}=useDraft();
  const [name,setName]=useState(draftSender);
  const [currency,setCurrency]=useState(prefs.homeCurrency);
  const [terms,setTerms]=useState(prefs.paymentTermsDays);
  const [error,setError]=useState(false);
  const step=steps[index] ?? 'ready';
  function advance() {
    if(step==='ready') {onStart();return;}
    if(step==='invoice') {
      if(!saveDraftSender(name.trim())) {setError(true);return;}
      if (!dirty) replace(blankDraft(currency,terms));
      setPref('homeCurrency',currency);
      setPref('paymentTermsDays',terms);
    }
    setIndex(index+1);
  }
  return <section className="onboarding device-setup" data-step={step} aria-labelledby="onboarding-title">
    <div className="ob-bar">
      <BackButton label="Back" onClick={()=>index?setIndex(index-1):onClose()}/>
      <SetupProgress step={Math.min(index+1,2)} count={2}/>
      {!index && <button type="button" className="ob-skip" onClick={onClose}>Skip for now</button>}
    </div>
    <FoxChase key={step==='ready'?'fox-ready':'fox-setup'} moment="setup"/>
    <form id="quick-setup" key={step} className="ob-stage" onSubmit={event=>{event.preventDefault();advance();}}>
      {step==='sender' && <>
        <StepHeading title="Who’s invoicing?" lead="Your name or business name tops every invoice."/>
        <label className="field"><span className="field-label">Your name</span>
          <input autoComplete="name" value={name} onChange={e=>setName(e.target.value)} required pattern=".*\S.*" maxLength={80}/></label>
      </>}
      {step==='invoice' && <>
        <StepHeading title="Your usual invoice" lead="You can change both on each one."/>
        <label className="field"><span className="field-label">Currency</span>
          <select value={currency} onChange={e=>setCurrency(e.target.value)}>
            {currencies.filter(c=>c.minor_units!==null).map(c=><option key={c.code}>{c.code}</option>)}</select></label>
        <div className="field"><span className="field-label" aria-hidden="true">Payment due after</span>
          <div className="terms-pick" role="group" aria-label="Payment terms">
            {PAYMENT_TERMS.map(n=><button key={n} type="button" aria-pressed={terms===n} onClick={()=>setTerms(n)}>{n} days</button>)}
            <Glide to="chosen"/>
          </div></div>
        {error && <p role="alert">Allow browser storage, then try again.</p>}
      </>}
      {step==='ready' && <StepHeading title="You’re all set" lead={currency+' · '+terms+' days. '+(dirty?'The invoice you started stays as it is. ':'')+'Download the PDF before you log out.'}/>}
    </form>
    <div className="ob-footer">
      <StepGuide step={step} index={index} count={2} needsChoice={false} fallback={false}/>
      <button className="button primary ob-continue" type="submit" form="quick-setup">{step==='invoice'?'Finish setup':step==='ready'?'Start invoicing':'Continue'}</button>
    </div>
  </section>;
}
