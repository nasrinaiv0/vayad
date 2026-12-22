import {Dialog} from '../../components/ui/Dialog';
import {deviceAccess, DeviceRecordContext, openDeviceRecords, versionKey} from '../../lib/deviceRecords';
import {useEffect, useMemo, useState, type ReactNode} from 'react';
import {Boot} from '../intro/Intro';
import {signOut} from './privateWorkspace';
import {deviceSlot} from './deviceAccounts';
import {useSubscription} from '../../lib/entitlement';
import {fixtureWorkspace} from '../../utils/supabase/client';
import {useWorkspaceData} from '../../lib/workspace';

type Decision = {owner:string; paid:boolean} & ({status:'ready';version:string} | {status:'full'|'unavailable'|'quota'});

export function DeviceGate({owner,children,hasCurrentSession}:{owner:string;children:ReactNode;hasCurrentSession:(owner:string)=>boolean}) {
  const paid = useSubscription();
  const {state, capabilities, retry} = useWorkspaceData();
  const ready = state.status !== 'loading';
  // The slot limit depends on the plan, so decide only when the plan is actually known. A failed plan
  // check is "unknown", never "Free": otherwise a paid user's second account would be shown the Free
  // device limit whenever the network drops.
  const planKnown = capabilities !== null;
  // A slot check only authorizes the identity and tier it actually checked.
  const [check, setCheck] = useState<Decision>();
  useEffect(()=>{
    if (fixtureWorkspace) return;
    if (!ready || !planKnown) { setCheck(undefined); return; }
    let current=true;
    const reset = (event:StorageEvent) => {
      if (event.storageArea !== localStorage || (event.key !== null && event.key !== versionKey(owner))) return;
      // An initial reservation in another tab doesn't invalidate anything.
      if (event.key !== null && event.oldValue === null) return;
      current = false;
      setCheck(undefined);
      retry();
    };
    window.addEventListener('storage',reset);
    void deviceSlot(owner,paid).then(ok=>{
      if (!current) return;
      setCheck(ok ? {owner,paid,status:'ready',version:openDeviceRecords(owner)} : {owner,paid,status:'full'});
    }).catch((err:unknown)=>{
      if (!current) return;
      const quota = err instanceof DOMException && err.name === 'QuotaExceededError';
      setCheck({owner,paid,status:quota ? 'quota' : 'unavailable'});
    });
    return ()=>{current=false;window.removeEventListener('storage',reset);};
  },[owner,paid,ready,planKnown,retry]);
  const access = useMemo(() => check?.status === 'ready'
    ? deviceAccess(check.owner, check.version, hasCurrentSession, version => setCheck(active => active === check ? {...check, version} : active))
    : null, [check,hasCurrentSession]);
  if (fixtureWorkspace) return children;
  const settled = check?.owner === owner && check.paid === paid ? check.status : undefined;
  if (ready && planKnown && settled === 'ready' && access) {
    return <DeviceRecordContext.Provider value={access}>{children}</DeviceRecordContext.Provider>;
  }
  if (!ready || (planKnown && !settled)) return <Boot/>;
  if (planKnown && settled === 'quota') return <StorageFull retry={retry}/>;
  const planFailed = !planKnown;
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

// An existing draft may predate the version key. Don't clear it to make space.
function StorageFull({retry}:{retry:()=>void}) {
  const [confirm,setConfirm] = useState(false);
  return <main className="access-retry">
    <img src="/fox/working.webp" width="116" height="116" alt=""/>
    <h1 role="alert">Device storage is full</h1>
    <p>Free some space on your device, then try again. Keep Vayad’s data to preserve your drafts.</p>
    <button type="button" className="button primary" onClick={retry}>Try again</button>
    <button type="button" className="button ghost" onClick={()=>setConfirm(true)}>Log out</button>
    <Dialog title="Log out and clear device data?" open={confirm} onClose={()=>setConfirm(false)} size="sm"
      description="Logging out removes this account’s drafts and contacts from this device. Any unsaved work will be lost.">
      <div className="button-row stretch">
        <button type="button" className="button secondary" onClick={()=>setConfirm(false)}>Cancel</button>
        <button type="button" className="button danger" onClick={()=>void signOut()}>Log out and clear</button>
      </div>
    </Dialog>
  </main>;
}
