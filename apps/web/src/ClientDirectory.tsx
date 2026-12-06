import {useEffect,useRef,useState,type FormEvent} from 'react';
import type {User} from '@supabase/supabase-js';
import {workspace} from './utils/supabase/client';

type Contact={id:string;name:string;email:string};
const pageSize=25;
function isContact(value:unknown):value is Contact {
  if(!value || typeof value!=='object')return false;
  const row=value as Partial<Contact>;
  return typeof row.id==='string' && typeof row.name==='string' && typeof row.email==='string';
}

function Contacts(){
  const dialog=useRef<HTMLDialogElement>(null);
  const [contacts,setContacts]=useState<Contact[]>([]);
  const [search,setSearch]=useState('');
  const [page,setPage]=useState(0);
  const [more,setMore]=useState(false);
  const [refresh,setRefresh]=useState(0);
  const [state,setState]=useState<'loading'|'ready'|'error'>('loading');
  const [editing,setEditing]=useState<Contact|null>(null);
  const [saveError,setSaveError]=useState('');
  const [saving,setSaving]=useState(false);
  const lock=useRef(false);

  useEffect(()=>{
    if(!workspace)return;
    const controller=new AbortController();
    setState('loading');setContacts([]);setMore(false);
    const timer=setTimeout(async()=>{
      try{
        let query=workspace!.from('workspace_clients').select('id,name,email');
        if(search.trim())query=query.ilike('name','%'+search.trim().replace(/[\\_%]/g,char=>'\\'+char)+'%');
        const first=page*pageSize;
        const {data,error}=await query.order('name').order('id').range(first,first+pageSize).abortSignal(controller.signal);
        if(controller.signal.aborted)return;
        if(error||!Array.isArray(data)||!data.every(isContact))throw Error();
        setContacts(data.slice(0,pageSize));setMore(data.length>pageSize);setState('ready');
      }catch{if(!controller.signal.aborted)setState('error')}
    },search?180:0);
    return ()=>{clearTimeout(timer);controller.abort()};
  },[search,page,refresh]);

  function open(contact?:Contact){
    setEditing(contact??{id:crypto.randomUUID(),name:'',email:''});
    setSaveError('');dialog.current?.showModal();
  }
  async function save(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(!workspace||!editing||lock.current)return;
    const fields=new FormData(event.currentTarget);
    const name=String(fields.get('name')??'').trim(),email=String(fields.get('email')??'').trim();
    if(!name){setSaveError('Enter a client name.');return}
    lock.current=true;setSaving(true);setSaveError('');
    try{
      const result=editing.name
        ? await workspace.from('workspace_clients').update({name,email}).eq('id',editing.id).select('id').single()
        : await workspace.from('workspace_clients').insert({id:editing.id,name,email}).select('id').single();
      if(result.error)throw result.error;
      dialog.current?.close();setSearch('');setPage(0);setRefresh(n=>n+1);
    }catch{setSaveError('Could not save this client. Your entries are still here.')}
    finally{lock.current=false;setSaving(false)}
  }
  return <>
    <div className="client-toolbar"><label className="search-label">Find a client<input type="search" value={search} onChange={e=>{setSearch(e.target.value);setPage(0)}}/></label>
      <button className="primary" onClick={()=>open()}>Add client</button></div>
    <section className="panel" aria-label="Client directory" aria-busy={state==='loading'}>
      {state==='loading'?<p role="status">Loading clients…</p>:state==='error'?<><p role="alert">Your client directory could not be loaded.</p><button className="secondary" onClick={()=>setRefresh(n=>n+1)}>Retry</button></>:contacts.length===0?<p role="status">{search?'No clients match your search.':'Your directory is empty. Add your first client to get started.'}</p>:contacts.map(contact=><button className="contact-row" key={contact.id} onClick={()=>open(contact)}>
        <span className="contact-person"><span className="client-avatar" aria-hidden="true">{Array.from(contact.name)[0]?.toUpperCase()}</span><span>{contact.name}<small>{contact.email}</small></span></span><span className="forward-arrow" aria-hidden="true"/>
      </button>)}
      {(page>0||more)&&<div className="client-toolbar"><button className="secondary" disabled={!page} onClick={()=>setPage(n=>n-1)}>Previous</button><span>Page {page+1}</span><button className="secondary" disabled={!more} onClick={()=>setPage(n=>n+1)}>Next</button></div>}
    </section>
    <dialog ref={dialog} aria-labelledby="contact-title" onCancel={e=>{if(saving)e.preventDefault()}} onClose={()=>setEditing(null)}>
      {editing&&<form key={editing.id} onSubmit={save}><div className="section-head"><h2 id="contact-title">{editing.name?'Client details':'Add client'}</h2><button type="button" className="secondary" disabled={saving} onClick={()=>dialog.current?.close()}>Close</button></div>
        <label>Client name<input name="name" defaultValue={editing.name} required maxLength={120}/></label>
        <label>Email address (optional)<input name="email" type="email" defaultValue={editing.email} maxLength={254}/></label>
        {saveError&&<p role="alert">{saveError}</p>}<button className="primary" disabled={saving}>{saving?'Saving…':'Save client'}</button></form>}
    </dialog>
  </>;
}

export function ClientDirectory({user}:{user:User|null}){
  return <><div className="section-head"><div><p className="eyebrow">WORKSPACE</p><h1>Clients</h1></div></div>
    {workspace&&user?<Contacts key={user.id}/>:<section className="panel"><h2>Your client directory</h2>
      <p className="client-intro">{workspace?'Keep contact details in your private workspace and find them by name.':'Client storage requires a connected workspace.'}</p>
      {workspace&&<button className="primary" onClick={()=>document.getElementById('workspace-account')?.click()}>Sign in to view clients</button>}</section>}
  </>;
}
