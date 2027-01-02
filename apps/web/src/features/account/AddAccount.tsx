import {useEffect, useState} from 'react';
import {Dialog} from '../../components/ui/Dialog';
import {beginAddition,type AdditionStep} from './accountAddition';
import {AuthenticatorCode} from './AuthenticatorChallenge';
import {SignInForm} from './SignInForm';
import {useOnlyOnDevice} from './LogoutDialog';

interface Props {
  owner:string; paid:boolean; back:()=>void; close:()=>void; openDraft:()=>void;
}

export function AddAccount({owner,paid,back,close,openDraft}:Props) {
  const [flow,setFlow]=useState<ReturnType<typeof beginAddition>>();
  const [state,show]=useState<AdditionStep>({step:'signin'});
  const [factor,setFactor]=useState('');
  const [busy,setBusy]=useState(false);
  const [committing,setCommitting]=useState(false);
  const onlyOnDevice=useOnlyOnDevice(owner);
  useEffect(()=>{
    const active=beginAddition(owner,show);
    setFlow(active);
    return ()=>active.close();
  },[owner]);

  async function confirm() {
    if(!flow || committing || state.step!=='confirm')return;
    setCommitting(true);
    if(!await flow.accept(paid)){
      setCommitting(false);
      show({step:'failed',message:'We couldn’t switch accounts. Please try again.'});
    }
  }
  const clears=state.step==='confirm'?onlyOnDevice():[];
  return <Dialog open onBack={back} onClose={close} busy={committing} size="sm"
    title={state.step==='confirm'?'Switch account?':state.step==='mfa'?'Verify your sign-in':'Sign in to Vayad'}>
    {state.step==='signin' && flow && <>
      <p className="field-hint account-add-note">Your current account stays open until you confirm the switch.</p>
      <SignInForm actions={flow.actions} busy={busy} setBusy={setBusy} onExit={()=>void flow.check()}/>
    </>}
    {state.step==='checking' && <p role="status">Checking your account…</p>}
    {state.step==='failed' && <p role="alert" className="field-hint">{state.message}</p>}
    {state.step==='mfa' && flow && <>
      {state.factors.length>1 && <label className="field">Authenticator<select value={factor} onChange={e=>setFactor(e.target.value)}>
        {state.factors.map((f,i)=><option key={f.id} value={f.id}>{f.friendly_name || 'Authenticator '+(i+1)}</option>)}
      </select></label>}
      <AuthenticatorCode busy={false} onVerify={code=>flow.factor(factor || state.factors[0]!.id,code,state.factors)}/>
      {state.error && <p role="alert" className="field-error">{state.error}</p>}
    </>}
    {state.step==='confirm' && <div className="form-stack">
      <p className="account-destination"><span className="account-tier">{state.paid?'Premium':'Free'}</span><strong dir="auto">{state.address}</strong></p>
      <p className="field-hint">{state.paid?'Switching logs you out of your current account.':'Free replaces the current account on this device.'}</p>
      {clears.length>0 && <>
        <p>Switching removes these from this device. You can’t get them back.</p>
        <ul className="logout-clears">{clears.map(item=><li key={item}>{item}</li>)}</ul>
        {paid && <p className="field-hint">Everything saved to your account stays.</p>}
        {clears.includes('Your open invoice') && <button className="button secondary block" disabled={committing} onClick={openDraft}>Open the invoice first</button>}
      </>}
      <button className={'button block '+(clears.length?'danger':'primary')} disabled={committing} onClick={()=>void confirm()}>
        {committing?'Switching…':clears.length?'Switch and clear':'Switch account'}
      </button>
      <button className="button ghost block" disabled={committing} onClick={back}>Cancel</button>
    </div>}
  </Dialog>;
}
