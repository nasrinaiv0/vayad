import {useEffect, useState, type ReactNode} from 'react';
import {Boot} from '../intro/Intro';
import {signOut} from './privateWorkspace';
import {deviceSlot} from './deviceAccounts';
import {useSubscription} from '../../lib/entitlement';
import {fixtureWorkspace} from '../../utils/supabase/client';
import {useWorkspaceData} from '../../lib/workspace';

export function DeviceGate({owner,children}:{owner:string;children:ReactNode}) {
  const paid = useSubscription();
  const {state, retry} = useWorkspaceData();
  const ready = state.status !== 'loading';
  // A slot check only authorizes the identity and tier it actually checked.
  const [check, setCheck] = useState<{owner:string; paid:boolean; status:'ready'|'full'|'unavailable'}>();
  const status = ready && check?.owner===owner && check.paid===paid ? check.status : 'waiting';
  useEffect(()=>{
    if (!ready || fixtureWorkspace) return;
    let current=true;
    void deviceSlot(owner,paid).then(ok=>{if(current) setCheck({owner,paid,status:ok?'ready':'full'});})
      .catch(()=>{if(current) setCheck({owner,paid,status:'unavailable'});});
    return ()=>{current=false;};
  },[owner,paid,ready]);
  if (fixtureWorkspace || status==='ready') return children;
  if (status==='waiting') return <Boot/>;
  return <main className="access-retry">
    <img src="/fox/working.webp" width="128" height="128" alt=""/>
    {status==='unavailable' ? <p role="alert">Allow browser storage to use your account on this device.</p> :
      <><h1>Device limit reached</h1>
        <p role="alert">{paid ? 'Premium allows up to three accounts on this device.' : 'Free allows one account on this device.'}</p>
        <p>Sign in with an existing account. To free a spot, open Profile and choose Remove from this device.</p></>}
    <button className="button primary" onClick={()=>void signOut()}>Return to sign-in</button>
    {(state.status==='error' || status==='unavailable') && <button className="button secondary" onClick={retry}>Try again</button>}
  </main>;
}
