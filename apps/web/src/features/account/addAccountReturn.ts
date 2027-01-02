import {activeAssociation} from './deviceAccounts';
import {isObject} from '../../lib/api';

const key='vayad.add-account.pkce';
type Reply = {code:string; verifier:string} | null;
let reply:{slot:string; result:Reply}|undefined;

// The existing tab must survive the round-trip. Only the short-lived PKCE proof
// and anonymous slot may cross the navigation. The new session stays in memory.
export function rememberProvider(verifier:unknown) {
  const slot=activeAssociation();
  if (!slot || typeof verifier!=='string' || !/^[a-zA-Z0-9._~-]{43,128}$/.test(verifier)) throw new Error('Provider unavailable');
  sessionStorage.setItem(key,JSON.stringify({slot,verifier,until:Date.now()+10*60_000}));
}

export function captureAddition(code:string|null): boolean {
  try {
    const saved:unknown=JSON.parse(sessionStorage.getItem(key) ?? 'null');
    sessionStorage.removeItem(key);
    if (!isObject(saved)) return false;
    if (typeof saved.slot==='string' && saved.slot===activeAssociation() &&
        typeof saved.verifier==='string' && typeof saved.until==='number' && saved.until>Date.now()) {
      reply={slot:saved.slot,result:code ? {code,verifier:saved.verifier} : null};
    }
    return true;
  } catch { return false; }
}

export const resumingAddition=()=> !!reply && reply.slot===activeAssociation();
export function takeAddition() {
  const result=resumingAddition() ? reply?.result : undefined;
  reply=undefined;
  return result;
}

let receiver: {owner:string; receive:(result:Reply)=>void} | undefined;
export function listenForAddition(owner:string, receive:(result:Reply)=>void) {
  const current={owner,receive};
  receiver=current;
  return () => { if(receiver===current) receiver=undefined; };
}
export function returnToAddition(owner:string,result:Reply) {
  if(receiver?.owner===owner) receiver.receive(result);
}
