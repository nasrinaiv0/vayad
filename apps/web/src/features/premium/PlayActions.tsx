import {useState} from 'react';
import {Dialog} from '../../components/ui/Dialog';
import type {PlayTerm} from '../../utils/android';
import type {PlayPanel} from './usePlayCheckout';

export function PlayActions({checkout,plan}:{checkout:PlayPanel;plan:PlayTerm}) {
  const [quote,setQuote]=useState<string>();
  const [agreed,setAgreed]=useState(false);
  const test=checkout.mode==='test';
  const price=checkout.prices?.[plan];
  const buy=!!price && !checkout.busy && !checkout.blocked && !checkout.restoreOnly;
  const period=plan==='annual'?'year':'month';
  function close(){setQuote(undefined);setAgreed(false);}
  return <div className="play-actions">
    {test ? <>
      <p className="premium-safe">Google Play test</p>
      <p className="premium-fine">Test checkout and restore here. Your live Vayad plan stays the same. Subscriptions renew automatically until canceled in Google Play.</p>
    </> : checkout.paid ? <p className="premium-safe">Premium is active on this account.</p>
      : checkout.restoreOnly ? <p className="premium-fine">New purchases are unavailable. You can still restore a Google Play subscription.</p>
      : price && <p className="premium-fine">Google Play charges {price} per {period}. Your subscription renews automatically until you cancel in Google Play.</p>}
    {checkout.message && <p role="status">{checkout.message}</p>}
    {price && <button type="button" className="button primary block" disabled={!buy}
      onClick={()=>setQuote(price)}>{test?'Test '+plan+' subscription':plan==='annual'?'Subscribe annually':'Subscribe monthly'}</button>}
    <button type="button" className="button secondary block" disabled={checkout.busy} onClick={checkout.restore}>Restore purchases</button>
    {quote && <Dialog open title={test?'Test with Google Play':'Subscribe with Google Play'} onClose={close} size="sm">
      <div className="form-stack">
        <strong>Vayad Premium · {quote} per {period}</strong>
        {test ? <>
          <p>Use a Google Play license tester account. An internal test build can still charge real money.</p>
          <p>Continue only if Google Play shows a test payment method. If it shows a real card, cancel. Tests renew faster than regular subscriptions.</p>
        </> : <>
          <p>Google Play charges you when you confirm. Your subscription renews automatically each {period}.</p>
          <p>Cancel in Google Play before your next renewal to avoid another charge. Deleting Vayad doesn’t cancel your subscription.</p>
        </>}
        <label className="play-consent">
          <input type="checkbox" checked={agreed} onChange={e=>setAgreed(e.target.checked)}/>
          {test?'I’m using a Google Play license tester account.':'I agree to pay '+quote+' per '+period+' until I cancel.'}
        </label>
        <button type="button" className="button primary block" disabled={!agreed || !buy || quote!==price} onClick={()=>{
          if(!agreed || !buy || quote!==price)return;
          close();
          checkout.buy(plan,quote);
        }}>Continue to Google Play</button>
        <button type="button" className="button ghost block" onClick={close}>Cancel</button>
      </div>
    </Dialog>}
  </div>;
}
