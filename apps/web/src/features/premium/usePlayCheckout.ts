import {createContext,useLayoutEffect,useRef,useState} from 'react';
import {ApiError,isObject} from '../../lib/api';
import {beforeLock} from '../../lib/deviceRecords';
import {assertPersonalSession,personalRequest} from '../../lib/personalRecords';
import {useWorkspaceData} from '../../lib/workspace';
import type {components} from '../../schema';
import {playBilling, type PlayCatalog, type PlayPrices, type PlayTerm} from '../../utils/android';

type Catalog = PlayCatalog | {mode:'off'};
type Receipt = components['schemas']['TestReceipt'] | components['schemas']['LiveReceipt'];
type Display = {
  mode:PlayCatalog['mode']; revision:number; restoreOnly:boolean; paid:boolean;
  prices?:PlayPrices; message:string; blocked:boolean;
};
type Action = {kind:'buy';plan:PlayTerm;price:string;revision:number} | {kind:'restore'|'resume'|'prices'};
export interface PlayPanel extends Display {
  busy:boolean;
  buy:(term:PlayTerm,price:string)=>void;
  restore:()=>void;
}

export const PlayCheckoutContext=createContext<PlayPanel|null>(null);

function catalog(value:unknown):value is Catalog {
  if (!isObject(value)) return false;
  if (value.mode==='off') return true;
  const test=value.mode==='test' && !('purchasable' in value) && Object.keys(value).length===6;
  const live=value.mode==='live' && typeof value.purchasable==='boolean' && Object.keys(value).length===7;
  return (test || live) && value.store==='play' &&
    typeof value.account==='string' && /^[a-f0-9]{64}$/.test(value.account) &&
    typeof value.product==='string' && /^[a-z0-9][a-z0-9._]{0,39}$/.test(value.product) &&
    typeof value.monthly==='string' && typeof value.annual==='string' && value.monthly!==value.annual &&
    [value.monthly,value.annual].every(id=>/^[a-z0-9][a-z0-9-]{0,62}$/.test(id));
}

function receipt(value:unknown):value is Receipt {
  return isObject(value) && (value.mode==='test'||value.mode==='live') && typeof value.active==='boolean' &&
    (value.plan==='monthly' || value.plan==='annual') && typeof value.state==='string' && !!value.state &&
    typeof value.expires_at==='string' && Number.isFinite(Date.parse(value.expires_at));
}

function same(a:PlayCatalog,b:PlayCatalog) {
  return a.mode===b.mode && (a.mode==='test' || (b.mode==='live' && a.purchasable===b.purchasable)) &&
    a.account===b.account && a.product===b.product && a.annual===b.annual && a.monthly===b.monthly;
}

/** Keep purchases outside page navigation, tied to exactly one verified login. The
 * native bridge reads Play. Only a fresh server account report can change access. */
export function usePlayCheckout(owner:string|null):PlayPanel|null {
  const {capabilities,confirmSubscription}=useWorkspaceData();
  const paid=capabilities?.premium_designs===true;
  const run=useRef<((action:Action)=>void)|null>(null);
  // A successful restore changes capabilities. Keep its listener and pending consent tied
  // to the login, so that applying the new plan cannot start a second restore.
  const membership=useRef({owner,paid});
  useLayoutEffect(()=>{
    const prior=membership.current;
    membership.current={owner,paid};
    if(prior.owner===owner && prior.paid && !paid)run.current?.({kind:'prices'});
  },[owner,paid]);
  const [view,setView]=useState<(Display & {owner:string;busy:boolean})|null>(null);
  useLayoutEffect(()=>{
    setView(null);
    if(!playBilling || !owner)return;
    const bridge=playBilling;
    const account=owner;
    const controller=new AbortController();
    const {signal}=controller;
    let working=false,revision=0;
    let pricesDue=false,unresolved=false;
    let inactiveMessage='';
    let previous:PlayCatalog|undefined;
    let state:Display|null=null;
    function update(next:Display|null) {
      state=next;
      if(!signal.aborted)setView(next && {...next,owner:account,busy:working});
    }
    async function perform(action:Action) {
      // A revoked plan may become Free while its verification call is still resolving.
      // Requote only after that result. Replaying the order would verify the same receipt twice.
      if(action.kind==='prices'){
        if(working){pricesDue=true;return;}
        if(unresolved || membership.current.paid || previous?.mode!=='live')return;
      }
      if(working || signal.aborted || (action.kind==='buy' && (!state?.prices || state.blocked ||
        state.restoreOnly || action.revision!==revision || state.prices[action.plan]!==action.price)))return;
      working=true;
      update(state);
      let checking:'store'|'receipt'|'membership'='store';
      try {
        const plans=await personalRequest(account,'/api/v1/store/catalog','POST',catalog,signal,{store:'play'});
        if (plans.mode==='off'){previous=undefined;update(null);return;}
        const changed=!previous || !same(previous,plans);
        if(changed || action.kind==='prices')revision++;
        previous=plans;
        const paid=membership.current.paid;
        const restoreOnly=plans.mode==='live' && (paid || !plans.purchasable);
        const base={mode:plans.mode,revision,restoreOnly,paid};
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
        if(action.kind==='prices'){
          if(plans.mode!=='live'){update(null);return;}
          update(restoreOnly ? {...base,message:inactiveMessage,blocked:true}
            : {...base,prices:await prices(),message:inactiveMessage,blocked:false});
          return;
        }
        if(action.kind==='buy' && (changed || restoreOnly)){
          // Even an identical price cannot carry consent across catalogs or accounts.
          update(restoreOnly ? {...base,message:'',blocked:true} :
            {...base,prices:await prices(),message:'The plans changed. Check the new prices first.',blocked:false});
          return;
        }
        const order=action.kind==='buy'
          ? await bridge.buy({...plans,plan:action.plan,price:action.price})
          : await bridge.restore(plans);
        await active();
        let message='',blocked=restoreOnly;
        inactiveMessage='';
        unresolved=order.status==='purchased' || order.status==='pending' || order.status==='wrongAccount';
        switch(order.status){
          case 'purchased': {
            checking='receipt';
            if(typeof order.token!=='string' || !/^[A-Za-z0-9._~-]{1,4096}$/.test(order.token) ||
              order.token==='.' || order.token==='..') throw new Error('Invalid order');
            const verified=await personalRequest(account,'/api/v1/store/verify','POST',receipt,signal,
              {store:'play',purchase_token:order.token,...(plans.mode==='live'?{mode:'live'}:{})});
            if(verified.mode!==plans.mode)throw new Error('Store mode changed');
            blocked=restoreOnly || verified.active;
            if(verified.mode==='test'){
              const term=verified.plan==='annual'?'Annual':'Monthly';
              message=verified.active?term+' test subscription verified. Your live plan is unchanged.':'This test subscription is no longer active.';
            } else {
              checking='membership';
              try { await confirmSubscription(signal); }
              catch(error) {
                // A fresh Free report is expected for an expired or revoked subscription.
                if(verified.active || !(error instanceof ApiError && error.status===403))throw error;
              }
              await active();
              if(!verified.active)inactiveMessage='This Google Play subscription is no longer active.';
              message=verified.active?'Google Play purchase verified.':inactiveMessage;
            }
            unresolved=false;
            break;
          }
          case 'empty':
            if(action.kind==='restore')message=plans.mode==='test'?'No test purchases found.':'No Google Play purchases found.';
            break;
          case 'pending':message='Waiting for Google Play. Return here or restore purchases when it finishes.';blocked=true;break;
          case 'cancelled':message='Checkout canceled.';break;
          case 'changed':message='The price changed. Check the new price first.';break;
          case 'wrongAccount':message='Sign in to the Vayad account that made the purchase.';blocked=true;break;
          default:throw new Error('Unexpected Play response');
        }
        // An unavailable product must never prevent restoring an existing purchase.
        if(restoreOnly || (blocked && plans.mode==='live')) {
          update({...base,message,blocked:true,
            ...(!restoreOnly && state?.revision===revision && state.prices ? {prices:state.prices} : {})});
          return;
        }
        const quote=await prices().catch(()=>undefined);
        update(quote ? {...base,prices:quote,message,blocked} :
          {...base,message:message || 'Google Play prices are unavailable. Try restoring purchases.',blocked:true});
      } catch {
        const paid=membership.current.paid;
        if(previous)update({mode:previous.mode,revision,paid,blocked:true,
          ...(state?.revision===revision && state.prices ? {prices:state.prices} : {}),
          restoreOnly:previous.mode==='live' && (paid || !previous.purchasable),
          message:checking==='membership'?'We couldn’t confirm Premium on this account. Try Restore purchases.':
            checking==='receipt'?'We couldn’t verify this purchase. Try Restore purchases.':
            'Google Play is unavailable. Check your connection and try Restore purchases.'});
      } finally {
        working=false;
        update(state);
        if(pricesDue){
          pricesDue=false;
          void perform({kind:'prices'});
        }
      }
    }
    const resume=()=>{if(!document.hidden)void perform({kind:'resume'});};
    run.current=action=>void perform(action);
    const removeLock=beforeLock(()=>controller.abort());
    document.addEventListener('visibilitychange',resume);
    queueMicrotask(resume);
    return ()=>{controller.abort();removeLock();run.current=null;document.removeEventListener('visibilitychange',resume);};
  },[owner,confirmSubscription]);
  if(!view || view.owner!==owner)return null;
  const subscribed=view.mode==='live' && paid;
  const {prices,...display}=view;
  return {...display,paid,
    ...(subscribed ? {restoreOnly:true,blocked:true} : prices ? {prices} : {}),
    buy:(plan,price)=>run.current?.({kind:'buy',plan,price,revision:view.revision}),
    restore:()=>run.current?.({kind:'restore'})};
}
