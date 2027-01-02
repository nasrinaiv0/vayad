import {PlayCheckoutContext, usePlayCheckout} from '../premium/usePlayCheckout';
import {deviceAccess, DeviceRecordContext, openDeviceRecords, versionKey} from '../../lib/deviceRecords';
import {useEffect, useMemo, useState, type ReactNode} from 'react';
import {Fox} from '../../components/ui/Fox';
import {Boot} from '../intro/Intro';
import {LogoutDialog} from './LogoutDialog';
import {endSignIn} from './privateWorkspace';
import {deviceSlot} from './deviceAccounts';
import {useSubscription} from '../../lib/entitlement';
import {forgetAccounts, hasDeviceRecords, hasRecords} from '../../lib/leftRecords';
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
    void deviceSlot(owner,paid,()=>!hasDeviceRecords(owner),()=>current && hasCurrentSession(owner)).then(ok=>{
      if (!current || !hasCurrentSession(owner)) return;
      // Only now can this account work here. Someone refused by the limit takes nothing from the person before them.
      if (!ok) { setCheck({owner,paid,status:'full'}); return; }
      const version = openDeviceRecords(owner);
      forgetAccounts(owner);
      setCheck({owner,paid,status:'ready',version});
    }).catch((err:unknown)=>{
      if (!current) return;
      const quota = err instanceof DOMException && err.name === 'QuotaExceededError';
      setCheck({owner,paid,status:quota ? 'quota' : 'unavailable'});
    });
    return ()=>{current=false;window.removeEventListener('storage',reset);};
  },[owner,paid,ready,planKnown,retry,hasCurrentSession]);
  const access = useMemo(() => check?.status === 'ready'
    ? deviceAccess(check.owner, check.version, hasCurrentSession, version => setCheck(active => active === check ? {...check, version} : active))
    : null, [check,hasCurrentSession]);
  // Plan changes recheck the device slot and remount the private workspace.
  // Keep the existing Play transaction with this verified login through that check.
  const checkout = usePlayCheckout(ready && planKnown && check?.owner === owner && check.status === 'ready' ? owner : null);
  if (fixtureWorkspace) return children;
  const settled = check?.owner === owner && check.paid === paid ? check.status : undefined;
  if (ready && planKnown && settled === 'ready' && access) {
    return <DeviceRecordContext.Provider value={access}>
      <PlayCheckoutContext.Provider value={checkout}>{children}</PlayCheckoutContext.Provider>
    </DeviceRecordContext.Provider>;
  }
  if (!ready || (planKnown && !settled)) return <Boot/>;
  if (planKnown && settled === 'quota') return <StorageFull owner={owner} retry={retry}/>;
  if (planKnown && settled === 'full') return <DeviceLimit owner={owner} paid={paid}/>;
  return <main className="access-retry">
    <Fox pose="working" size={120}/>
    <p role="alert">{planKnown ? 'Allow browser storage to use your account on this device.'
      : 'We couldn’t check your plan. Check your connection, then try again.'}</p>
    <button type="button" className="button primary" onClick={retry}>Try again</button>
    <LeaveButton owner={owner}/>
  </main>;
}

/** Leaving clears this device, so it is never the main button and never happens without a question. */
function LeaveButton({owner}:{owner:string}) {
  const [asking,setAsking] = useState(false);
  return <>
    <button type="button" className="button ghost" onClick={()=>setAsking(true)}>Log out</button>
    {asking && <LogoutDialog owner={owner} onClose={()=>setAsking(false)}/>}
  </>;
}

function DeviceLimit({owner,paid}:{owner:string;paid:boolean}) {
  const [asking,setAsking] = useState(false);
  const locked = paid && hasDeviceRecords(owner);
  // An account that never got a place on this device left nothing here, so there is nothing to ask and nothing to
  // clear. What is here belongs to the person before, whose sign-in may have ended by itself.
  const leave = async () => { if (hasRecords(owner) || !await endSignIn().catch(()=>false)) setAsking(true); };
  return <main className="access-retry">
    <Fox pose="working" size={120}/>
    <h1>{locked ? 'Work locked' : 'Device limit reached'}</h1>
    <p role="alert">{locked ? 'The previous account still has work on this device.' : paid ? 'Premium allows up to three accounts on this device.' : 'Free allows one account on this device.'}</p>
    <p>Sign in with the previous account, save any work you want to keep, then log out to switch.</p>
    <button type="button" className="button primary" onClick={()=>void leave()}>Use another account</button>
    {asking && <LogoutDialog owner={owner} onClose={()=>setAsking(false)}/>}
  </main>;
}

// An existing draft may predate the version key. Don't clear it to make space.
function StorageFull({owner,retry}:{owner:string;retry:()=>void}) {
  return <main className="access-retry">
    <Fox pose="working" size={120}/>
    <h1 role="alert">Device storage is full</h1>
    <p>Free some space on your device, then try again. Don’t clear Vayad’s data, or you lose the open invoice.</p>
    <button type="button" className="button primary" onClick={retry}>Try again</button>
    <LeaveButton owner={owner}/>
  </main>;
}
