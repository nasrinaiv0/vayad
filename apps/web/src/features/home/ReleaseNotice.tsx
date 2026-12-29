import {useEffect, useState} from 'react';
import {X} from 'lucide-react';
import {android} from '../../utils/android';
import {workspace} from '../../utils/supabase/client';
import {assertPersonalSession} from '../../lib/personalRecords';
import {isObject} from '../../lib/api';

const titles={info:'Vayad news',update:'Update available',maintenance:'Maintenance'};
const dismissed=new Map<string,number>();

/** Optional, plain text only. Home must work during a rollout or service outage. */
export function ReleaseNotice({owner}:{owner:string}) {
  const [notice,setNotice]=useState<{title:string;message:string;revision:number}|null>(null);
  useEffect(()=>{
    const controller=new AbortController();
    const {signal}=controller;
    async function load() {
      if (!workspace) return;
      const token=await assertPersonalSession(owner,signal);
      const {data,error}=await workspace.rpc('release_notice',{p_platform:android?'android':'web',p_version:import.meta.env.VITE_APP_VERSION})
        .setHeader('Authorization','Bearer '+token).abortSignal(signal);
      if (signal.aborted || error || !isObject(data) || typeof data.kind!=='string' || !Object.hasOwn(titles,data.kind)
        || typeof data.message!=='string' || !data.message || Array.from(data.message).length>240
        || typeof data.revision!=='number' || !Number.isSafeInteger(data.revision) || dismissed.get(owner)===data.revision) return;
      setNotice({title:titles[data.kind as keyof typeof titles],message:data.message,revision:data.revision});
    }
    void load().catch(()=>undefined);
    return ()=>controller.abort();
  },[owner]);
  if (!notice) return null;
  return <aside className="panel-card grouped-row" aria-label="Vayad notice">
    <span className="grouped-label"><strong>{notice.title}</strong><span style={{overflowWrap:'anywhere'}}>{notice.message}</span></span>
    <button className="icon-button" type="button" aria-label="Dismiss notice" onClick={()=>{dismissed.set(owner,notice.revision);setNotice(null);}}><X size={18}/></button>
  </aside>;
}
