import {useState} from 'react';
import {BackButton} from '../../components/ui/PageBar';
import {Glide} from '../../components/ui/Glide';
import {Icon} from '../../components/ui/primitives';
import {FoxChase} from '../../components/ui/FoxChase';
import {isObject} from '../../lib/api';
import {currencies, isDraftCurrency} from '../../lib/markets';
import {PAYMENT_TERMS, usePreferences} from '../../lib/preferences';
import {blankDraft, useDraft} from '../../lib/draft';
import {useUnsaved} from '../../lib/unsaved';
import {StepGuide} from './StepGuide';
import {useSetupStep} from './useSetupStep';
import {SetupProgress} from '../account/SignInCelebration';
import {StepHeading} from './steps';
import './onboarding.css';

const steps = ['sender','invoice','ready'] as const;
interface Answers {name:string; currency:string; terms:typeof PAYMENT_TERMS[number]}
function parseAnswers(value:unknown):Answers|null {
  if (!isObject(value) || typeof value.name!=='string' || typeof value.currency!=='string' || !isDraftCurrency(value.currency)) return null;
  const terms=PAYMENT_TERMS.find(days=>days===value.terms);
  return terms===undefined ? null : {name:value.name, currency:value.currency, terms};
}

/** Personal setup uses device settings only. No business profile, upload or design request. */
export function DeviceSetup({onClose, onStart}:{onClose:()=>void;onStart:()=>void}) {
  const [prefs,setPref]=usePreferences();
  const {draftSender,saveDraftSender,dirty,replace}=useDraft();
  const {kept,keep,forget}=useUnsaved('quick-setup',parseAnswers);
  const [answers,setAnswers]=useState<Answers>(kept ?? {name:draftSender,currency:prefs.homeCurrency,terms:prefs.paymentTermsDays});
  const {name,currency,terms}=answers;
  const [error,setError]=useState(false);
  const {step,index,direction,forward,back,leave}=useSetupStep({steps,first:'sender',allowed:wanted=>wanted==='sender' || name.trim()!==''});
  function answer(change:Partial<Answers>) {
    const next={...answers,...change};
    setAnswers(next);
    keep(next);
  }
  function advance() {
    if(step==='ready') {leave(onStart);return;}
    if(step==='invoice') {
      if(!saveDraftSender(name.trim())) {setError(true);return;}
      if (!dirty) replace(blankDraft(currency,terms));
      setPref('homeCurrency',currency);
      setPref('paymentTermsDays',terms);
      forget();
    }
    forward();
  }
  return <section className="onboarding device-setup" data-step={step} aria-labelledby="onboarding-title">
    <div className="ob-bar">
      <BackButton label="Back" onClick={()=>back(onClose)}/>
      <SetupProgress step={Math.min(index+1,2)} count={2}/>
      {!index && <button type="button" className="ob-skip" onClick={()=>{forget();leave(onClose);}}>Skip for now</button>}
    </div>
    <FoxChase key={step==='ready'?'fox-ready':'fox-setup'} moment="setup"/>
    <form id="quick-setup" key={step} className="ob-stage" data-direction={direction>0?'forward':'back'} onSubmit={event=>{event.preventDefault();advance();}}>
      {step==='sender' && <>
        <StepHeading title="Who’s invoicing?" lead="Your name or business name tops every invoice."/>
        <label className="field"><span className="field-label">Your name</span>
          <input autoComplete="name" value={name} onChange={e=>answer({name:e.target.value})} required pattern=".*\S.*" maxLength={80}/></label>
      </>}
      {step==='invoice' && <>
        <StepHeading title="Your usual invoice" lead="You can change both on each one."/>
        <label className="field"><span className="field-label">Currency</span>
          <select value={currency} onChange={e=>answer({currency:e.target.value})}>
            {currencies.filter(c=>c.minor_units!==null).map(c=><option key={c.code}>{c.code}</option>)}</select></label>
        <div className="field"><span className="field-label" aria-hidden="true">Payment due after</span>
          <div className="terms-pick" role="group" aria-label="Payment terms">
            {PAYMENT_TERMS.map(n=><button key={n} type="button" aria-pressed={terms===n} onClick={()=>answer({terms:n})}>{n} days</button>)}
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
