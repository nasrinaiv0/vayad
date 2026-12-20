import {useState} from 'react';
import {ChevronLeft, X} from 'lucide-react';
import {Icon} from '../../components/ui/primitives';
import {FoxChase} from '../../components/ui/FoxChase';
import {useWorkspaceData} from '../../lib/workspace';
import {currencies} from '../../lib/markets';
import {PAYMENT_TERMS, usePreferences} from '../../lib/preferences';
import {blankDraft, useDraft} from '../../lib/draft';
import {StepGuide} from './StepGuide';
import {StepHeading} from './steps';
import './onboarding.css';

const steps = ['sender','currency','terms','ready'] as const;

/** Personal setup uses device settings only. No business profile, upload or design request. */
export function DeviceSetup({onClose, onStart}:{onClose:()=>void;onStart:()=>void}) {
  const {local}=useWorkspaceData();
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
    if(step==='terms') {
      if(!saveDraftSender(name.trim())) {setError(true);return;}
      if (!dirty) replace(blankDraft(currency,terms));
      setPref('homeCurrency',currency);
      setPref('paymentTermsDays',terms);
    }
    setIndex(index+1);
  }
  return <section className="onboarding device-setup" data-step={step} aria-labelledby="onboarding-title">
    <div className="ob-bar">
      <button type="button" className="icon-button settings-back" aria-label={index?'Back':'Close'} onClick={()=>index?setIndex(index-1):onClose()}><Icon as={index?ChevronLeft:X} size={23}/></button>
      <ol className="onboarding-steps" aria-label={'Step '+Math.min(index+1,3)+' of 3'}>{steps.slice(0,-1).map((s,i)=><li key={s} className={i<=index?'done':''}/>)}</ol>
      {!index && <button type="button" className="ob-skip" onClick={onClose}>Skip for now</button>}
    </div>
    <FoxChase key={step==='ready'?'fox-ready':'fox-setup'} moment="setup"/>
    <form id="quick-setup" key={step} className="ob-stage" onSubmit={event=>{event.preventDefault();advance();}}>
      {step==='sender' && <>
        <StepHeading title="Who’s invoicing?" lead="This name appears on your standard invoice."/>
        <label className="field"><span className="field-label">Your name</span>
          <input autoComplete="name" value={name} onChange={e=>setName(e.target.value)} required pattern=".*\S.*" maxLength={80}/></label>
      </>}
      {step==='currency' && <>
        <StepHeading title="Choose your currency" lead="You can change it on each invoice."/>
        <label className="field"><span className="field-label">Currency</span>
          <select value={currency} onChange={e=>setCurrency(e.target.value)}>
            {currencies.filter(c=>c.minor_units!==null).map(c=><option key={c.code}>{c.code}</option>)}</select></label>
      </>}
      {step==='terms' && <>
        <StepHeading title="When is payment due?" lead="Choose the usual number of days after the invoice date."/>
        <div className="terms-pick" role="group" aria-label="Payment terms">
          {PAYMENT_TERMS.map(n=><button key={n} type="button" className={'button '+(terms===n?'primary':'secondary')}
            aria-pressed={terms===n} onClick={()=>setTerms(n)}>{n} days</button>)}
        </div>
        {error && <p role="alert">Allow browser storage, then try again.</p>}
      </>}
      {step==='ready' && <StepHeading title="You’re all set" lead={currency+' · '+terms+' days. '+(dirty?'Your current draft stays unchanged. ':'')+(local?'Your draft stays in this browser.':'Download the PDF before you log out.')}/>}
    </form>
    <div className="ob-footer">
      <StepGuide step={step} index={index} count={3} needsChoice={false} fallback={false} clientsSaved={false}/>
      <button className="button primary ob-continue" type="submit" form="quick-setup">{step==='terms'?'Finish setup':step==='ready'?'Start invoicing':'Continue'}</button>
    </div>
  </section>;
}
