import {useEffect, useState, type ReactNode} from 'react';
import {Boot} from '../intro/Intro';
import {signOut} from './privateWorkspace';
import {deviceSlot} from './deviceAccounts';
import {useSubscription} from '../../lib/entitlement';
import {fixtureWorkspace} from '../../utils/supabase/client';
import {useWorkspaceData} from '../../lib/workspace';

type Decision = 'ready' | 'full' | 'unavailable';

export function DeviceGate({owner,children}:{owner:string;children:ReactNode}) {
  const paid = useSubscription();
  const {state, capabilities, retry} = useWorkspaceData();
  const ready = state.status !== 'loading';
  // The slot limit depends on the plan, so decide only when the plan is actually known. A failed plan
  // check is "unknown", never "Free": otherwise a paid user's second account would be shown the Free
  // device limit whenever the network drops.
  const planKnown = capabilities !== null;
  // A slot check only authorizes the identity and tier it actually checked.
  const [check, setCheck] = useState<{owner:string; paid:boolean; status:Decision}>();
  useEffect(()=>{
    if (!ready || !planKnown || fixtureWorkspace) return;
    let current=true;
    void deviceSlot(owner,paid).then(ok=>{if(current) setCheck({owner,paid,status:ok?'ready':'full'});})
      .catch(()=>{if(current) setCheck({owner,paid,status:'unavailable'});});
    return ()=>{current=false;};
  },[owner,paid,ready,planKnown]);
  if (fixtureWorkspace) return children;
  // Keep this identity's last decision while its plan is rechecked, so a background refresh (or one that
  // fails offline) never unmounts the open workspace. A real downgrade still re-decides once it is known.
  const mine = check?.owner === owner ? check : undefined;
  const settled = mine && (!planKnown || mine.paid === paid) ? mine.status : undefined;
  if (settled === 'ready' || (ready && mine?.status === 'ready')) return children;
  if (!ready || (planKnown && !settled)) return <Boot/>;
  const planFailed = !planKnown && !mine;
  return <main className="access-retry">
    <img src="/fox/working.webp" width="128" height="128" alt=""/>
    {planFailed ? <p role="alert">We couldn’t check your plan. Check your connection, then try again.</p> :
      settled==='unavailable' ? <p role="alert">Allow browser storage to use your account on this device.</p> :
      <><h1>Device limit reached</h1>
        <p role="alert">{paid ? 'Premium allows up to three accounts on this device.' : 'Free allows one account on this device.'}</p>
        <p>Sign in with an existing account. To free a spot, open Profile and choose Remove from this device.</p></>}
    <button className="button primary" onClick={()=>void signOut()}>Return to sign-in</button>
    {(state.status==='error' || planFailed || settled==='unavailable') && <button className="button secondary" onClick={retry}>Try again</button>}
  </main>;
}
