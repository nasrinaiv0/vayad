import {useEffect,useRef,useState,type FormEvent} from 'react';
import {createClient,type User} from '@supabase/supabase-js';
import type {components} from './schema';

type Draft=components['schemas']['DraftQuote'];
const url=import.meta.env.VITE_SUPABASE_URL;
const publishable=import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
export const workspace=typeof url==='string' && /^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url) &&
  typeof publishable==='string' && publishable.startsWith('sb_publishable_')
  ? createClient(url,publishable,{auth:{persistSession:false,detectSessionInUrl:false}}):null;

export function useWorkspaceUser(){
  const [user,setUser]=useState<User|null>(null);
  useEffect(()=>{
    const subscription=workspace?.auth.onAuthStateChange((_event,session)=>setUser(session?.user??null));
    return ()=>subscription?.data.subscription.unsubscribe();
  },[]);
  return user;
}

type SavedDraft=Draft & {id:string;created_at:string};
function valid(row:unknown):row is SavedDraft{
  if(!row||typeof row!=='object')return false;
  const d=row as Partial<SavedDraft>;
  return typeof d.id==='string'&&typeof d.created_at==='string'&&Number.isFinite(Date.parse(d.created_at))&&
    ['PHP','EUR','USD'].includes(d.currency??'')&&Array.isArray(d.items)&&d.items.length>0&&d.items.length<=50&&
    d.items.every(x=>x && typeof x.quantity==='string'&&typeof x.unit_price==='string'&&
      /^(0|[1-9]\d{0,5})(\.\d{1,3})?$/.test(x.quantity)&&Number(x.quantity)>0&&
      /^(0|[1-9]\d{0,6})(\.\d{1,2})?$/.test(x.unit_price));
}

export function Account({user,openDraft}:{user:User|null;openDraft:(draft:Draft)=>void}){
  const dialog=useRef<HTMLDialogElement>(null);
  const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
  const [rows,setRows]=useState<SavedDraft[]>([]);
  useEffect(()=>{
    if(!open||!workspace||!user)return;
    const controller=new AbortController();
    setMessage('Loading drafts…');
    void workspace.from('invoice_drafts').select('id,created_at,currency,items').order('created_at',{ascending:false}).limit(50).abortSignal(controller.signal).then(({data,error})=>{
      if(controller.signal.aborted)return;
      const drafts=(data??[]).filter(valid);
      setRows(drafts);setMessage(error?'Could not load your drafts.':drafts.length?'':'No saved drafts yet.');
    });
    return ()=>controller.abort();
  },[open,user]);
  async function signIn(event:FormEvent<HTMLFormElement>){
    event.preventDefault();if(!workspace||busy)return;
    const values=new FormData(event.currentTarget);setBusy(true);setMessage('');
    try{
      const {error}=await workspace.auth.signInWithPassword({email:String(values.get('email')),password:String(values.get('password'))});
      if(error)setMessage('Sign-in failed. Check your details and try again.');
      else dialog.current?.close();
    }catch{setMessage('Sign-in is unavailable. Try again.')}finally{setBusy(false)}
  }
  if(!workspace)return null;
  return <><button className="account-button" onClick={()=>{setMessage('');setOpen(true);dialog.current?.showModal()}}>Account</button>
    <dialog ref={dialog} aria-labelledby="account-heading" onClose={()=>{setOpen(false);setMessage('');setRows([])}}>
      <div className="section-head"><h2 id="account-heading">{user?'Private workspace':'Sign in to Vayad'}</h2><button className="secondary" onClick={()=>dialog.current?.close()}>Close</button></div>
      {open && (user?<><p>{user.email}</p><h3>Recent drafts</h3>{rows.map(row=><button key={row.id} className="saved-draft" onClick={()=>{dialog.current?.close();openDraft(row)}}>{row.currency} draft · {row.items.length} {row.items.length===1?'item':'items'}<small>{new Date(row.created_at).toLocaleString()}</small></button>)}<button className="secondary" onClick={async()=>{const {error}=await workspace!.auth.signOut({scope:'local'});if(error)setMessage('Sign-out failed. Try again.')}}>Sign out</button></>:<form onSubmit={signIn}>
        <label>Email address<input required name="email" type="email" autoComplete="username"/></label>
        <label>Password<input required name="password" type="password" autoComplete="current-password"/></label>
        <button className="primary" disabled={busy}>{busy?'Signing in…':'Sign in'}</button></form>)}
      <p role="status">{message}</p>
    </dialog></>;
}

export function SaveDraft({draft}:{draft:Draft}){
  const [status,setStatus]=useState(''),[id]=useState(()=>crypto.randomUUID());
  const guard=useRef(false);
  async function save(){
    if(!workspace||guard.current)return;
    guard.current=true;setStatus('Saving…');
    try{
      const {error}=await workspace.from('invoice_drafts').insert({id,...draft});
      if(error&&error.code!=='23505')throw error;
      setStatus('Saved to your workspace');
    }catch{guard.current=false;setStatus('Save failed. Try again.')}
  }
  return <div><button type="button" className="secondary save-private" disabled={guard.current} onClick={()=>void save()}>Save private draft</button><p role="status">{status}</p></div>;
}
