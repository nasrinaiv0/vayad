import {useEffect,useRef,useState} from 'react';
import {isObject} from '../../lib/api';
import {assertPersonalSession,personalRequest} from '../../lib/personalRecords';
import type {components} from '../../schema';
import {playBilling, type PlayCatalog, type PlayPrices, type PlayTerm} from '../../utils/android';

type Catalog = PlayCatalog | {mode:'off'};
type Receipt = components['schemas']['TestReceipt'];
type Display = {prices?:PlayPrices; message:string; blocked:boolean};
type Action = {kind:'buy';plan:PlayTerm;price:string} | {kind:'restore'|'resume'};
export interface PlayPanel extends Display {
  busy:boolean;
  buy:(term:PlayTerm,price:string)=>void;
  restore:()=>void;
}

function catalog(value:unknown):value is Catalog {
  return isObject(value) && (value.mode==='off' || (value.mode==='test' && value.store==='play' &&
    typeof value.account==='string' && /^[a-f0-9]{64}$/.test(value.account) &&
    typeof value.product==='string' && /^[a-z0-9][a-z0-9._]{0,39}$/.test(value.product) &&
    typeof value.monthly==='string' && typeof value.annual==='string' && value.monthly!==value.annual &&
    [value.monthly,value.annual].every(id=>/^[a-z0-9][a-z0-9-]{0,62}$/.test(id))));
}

function receipt(value:unknown):value is Receipt {
  return isObject(value) && value.mode==='test' && typeof value.active==='boolean' &&
    (value.plan==='monthly' || value.plan==='annual') && typeof value.state==='string' &&
    typeof value.expires_at==='string' && Number.isFinite(Date.parse(value.expires_at));
}

function same(a:PlayCatalog,b:PlayCatalog) {
  return a.account===b.account && a.product===b.product && a.annual===b.annual && a.monthly===b.monthly;
}

/** Keep purchases outside page navigation, tied to exactly one verified login. The
 * native bridge reads Play and the server verifies. A sandbox result never grants Premium. */
export function usePlayCheckout(owner:string|null):PlayPanel|null {
  const run=useRef<((action:Action)=>void)|null>(null);
  const [view,setView]=useState<(Display & {owner:string;busy:boolean})|null>(null);
  useEffect(()=>{
    setView(null);
    if(!playBilling || !owner)return;
    const bridge=playBilling;
    const account=owner;
    const controller=new AbortController();
    const {signal}=controller;
    let working=false;
    let previous:PlayCatalog|undefined;
    let state:Display|null=null;
    function update(next:Display|null) {
      state=next;
      if(!signal.aborted)setView(next && {...next,owner:account,busy:working});
    }
    async function perform(action:Action) {
      if(working || signal.aborted || (action.kind==='buy' && (!state?.prices || state.blocked ||
        state.prices[action.plan]!==action.price)))return;
      working=true;
      update(state);
      let checking=false;
      try {
        const plans=await personalRequest(account,'/api/v1/store/catalog','POST',catalog,signal,{store:'play'});
        if (plans.mode==='off'){previous=undefined;update(null);return;}
        const changed=previous && !same(previous,plans);
        previous=plans;
        const active=()=>assertPersonalSession(account,signal);
        const prices=async()=>{
          const result=await bridge.offers(plans);
          await active();
          for(const price of [result.annual,result.monthly]) {
            if(typeof price!=='string' || !price.trim() || price.length>128 || /[\u0000-\u001f\u007f]/.test(price))
              throw new Error('Play pricing unavailable');
          }
          return result;
        };
        if(changed && action.kind==='buy'){
          update({prices:await prices(),message:'The plans changed. Check the new prices first.',blocked:false});
          return;
        }
        const order=action.kind==='buy'
          ? await bridge.buy({...plans,plan:action.plan,price:action.price})
          : await bridge.restore(plans);
        await active();
        let message='',blocked=false;
        switch(order.status){
          case 'purchased': {
            checking=true;
            if(typeof order.token!=='string' || !/^[A-Za-z0-9._~-]{1,4096}$/.test(order.token) ||
              order.token==='.' || order.token==='..') throw new Error('Invalid order');
            const verified=await personalRequest(account,'/api/v1/store/verify','POST',receipt,signal,
              {store:'play',purchase_token:order.token});
            const term=verified.plan==='annual'?'Annual':'Monthly';
            blocked=verified.active;
            message=verified.active?term+' test subscription verified. Your live plan is unchanged.':'This test subscription is no longer active.';
            break;
          }
          case 'empty':message=action.kind==='restore'?'No test purchases found.':'';break;
          case 'pending':message='Waiting for Google Play. Return here or restore purchases when it finishes.';blocked=true;break;
          case 'cancelled':message='Checkout canceled.';break;
          case 'changed':message='The price changed. Check the new price first.';break;
          case 'wrongAccount':message='Sign in to the Vayad account that made the purchase.';blocked=true;break;
          default:throw new Error('Unexpected Play response');
        }
        checking=false;
        // An unavailable product must never prevent restoring an existing purchase.
        const quote=await prices().catch(()=>undefined);
        update(quote ? {prices:quote,message,blocked} : {message:message || 'Google Play prices are unavailable. Try restoring purchases.',blocked:true});
      } catch {
        if(previous)update({...state,blocked:true,message:checking?'We couldn’t verify this purchase. Try Restore purchases.':
          'Google Play is unavailable. Check your connection and try Restore purchases.'});
      } finally {
        working=false;
        update(state);
      }
    }
    const resume=()=>{if(!document.hidden)void perform({kind:'resume'});};
    run.current=action=>void perform(action);
    document.addEventListener('visibilitychange',resume);
    queueMicrotask(resume);
    return ()=>{controller.abort();run.current=null;document.removeEventListener('visibilitychange',resume);};
  },[owner]);
  return view && view.owner===owner ? {...view,buy:(plan,price)=>run.current?.({kind:'buy',plan,price}),
    restore:()=>run.current?.({kind:'restore'})} : null;
}
