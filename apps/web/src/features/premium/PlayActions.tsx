import {useState} from 'react';
import {Dialog} from '../../components/ui/Dialog';
import type {PlayTerm} from '../../utils/android';
import type {PlayPanel} from './usePlayCheckout';

export function PlayActions({checkout,plan}:{checkout:PlayPanel;plan:PlayTerm}) {
  const [quote,setQuote]=useState<string>();
  const [tester,setTester]=useState(false);
  const price=checkout.prices?.[plan];
  const buy=!!price && !checkout.busy && !checkout.blocked;
  function close(){setQuote(undefined);setTester(false);}
  return <div className="play-actions">
    <p className="premium-safe">Google Play test</p>
    <p className="premium-fine">Test checkout and restore here. Your live Vayad plan stays the same. Subscriptions renew automatically until canceled in Google Play.</p>
    {checkout.message && <p role="status">{checkout.message}</p>}
    {price && <button type="button" className="button primary block" disabled={!buy}
      onClick={()=>setQuote(price)}>Test {plan} subscription</button>}
    <button type="button" className="button secondary block" disabled={checkout.busy} onClick={checkout.restore}>Restore purchases</button>
    {quote && <Dialog open title="Test with Google Play" onClose={close} size="sm">
      <div className="form-stack">
        <strong>Vayad Premium · {quote} per {plan==='annual'?'year':'month'}</strong>
        <p>Use a Google Play license tester account. An internal test build can still charge real money.</p>
        <p>Continue only if Google Play shows a test payment method. If it shows a real card, cancel. Tests renew faster than regular subscriptions.</p>
        <label className="play-tester"><input type="checkbox" checked={tester} onChange={e=>setTester(e.target.checked)}/>I’m using a Google Play license tester account.</label>
        <button type="button" className="button primary block" disabled={!tester || !buy || quote!==price} onClick={()=>{
          if(!tester || !buy || quote!==price)return;
          close();
          checkout.buy(plan,quote);
        }}>Continue to Google Play</button>
        <button type="button" className="button ghost block" onClick={close}>Cancel</button>
      </div>
    </Dialog>}
  </div>;
}
