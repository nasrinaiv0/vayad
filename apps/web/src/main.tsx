import {StrictMode,useState,useRef,useEffect,type FormEvent} from 'react';
import {createRoot} from 'react-dom/client';
import type {components} from './schema';
import './styles.css';
import {Account,SaveDraft,useWorkspaceUser} from './PrivateWorkspace';
import {NewDraftButton} from './NewDraftButton';
import {WorkspaceHeader} from './WorkspaceHeader';
import {WorkspaceTools,DraftDetails} from './WorkspaceTools';
import {ClientDirectory} from './ClientDirectory';
import {Aries} from './Aries';
import {TemplateLibrary} from './TemplateLibrary';
type Draft=components['schemas']['DraftQuote'];
type Result=components['schemas']['QuoteResult'];
type Tab='Home'|'Invoices'|'Templates'|'Clients';
type Item={id:number;quantity:string;unit_price:string};
const blankLine={quantity:'1',unit_price:'0.00'};
const tabs:Tab[]=['Home','Invoices','Templates','Clients'];
const paths:Record<Tab,string>={
 Home:'M3 10.5 12 3l9 7.5V21h-6v-6H9v6H3z',
 Invoices:'M6 3h9l4 4v14H6z M14 3v5h5 M9 12h7 M9 16h7',
 Templates:'M3 3h8v8H3z M13 3h8v8h-8z M3 13h8v8H3z M13 13h8v8h-8z',
 Clients:'M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2 M10 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M17 4a4 4 0 0 1 0 7 M20 21v-2a4 4 0 0 0-3-4'};
function Icon({tab}:{tab:Tab}){return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={paths[tab]}/></svg>}
function isQuote(value:unknown,currency:Draft['currency'],count:number):value is Result{
 if(!value||typeof value!=='object')return false;
 const v=value as Record<string,unknown>;
 return v.kind==='provisional'&&v.currency===currency&&typeof v.subtotal==='string'&&/^\d{1,16}\.\d{2}$/.test(v.subtotal)&&Array.isArray(v.line_totals)&&v.line_totals.length===count&&v.line_totals.every(x=>typeof x==='string'&&/^\d{1,16}\.\d{2}$/.test(x));
}
function Root(){
 const user=useWorkspaceUser();
 return <App key={user?.id??'guest'} user={user}/>;
}
function tabFromLocation():Tab{
 const fragment=window.location.hash.slice(1).toLowerCase();
 return tabs.find(name=>name.toLowerCase()===fragment)??'Home';
}
function focusWorkspace(){
 requestAnimationFrame(()=>{
  const content=document.getElementById('content');
  content?.scrollTo(0,0);
  content?.focus({preventScroll:true});
  window.scrollTo(0,0);
 });
}
function App({user}:{user:ReturnType<typeof useWorkspaceUser>}){
 const [tab,setTab]=useState<Tab>(tabFromLocation);
 const [items,setItems]=useState<Item[]>([{id:0,...blankLine}]);
 const next=useRef(1);
 const [currency,setCurrency]=useState<Draft['currency']>('PHP');
 const [quote,setQuote]=useState<Result|null>(null);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const pending=useRef<AbortController|null>(null);
 const actionsTrigger=useRef<HTMLButtonElement>(null);
 useEffect(()=>{
  function followHash(){setTab(tabFromLocation());focusWorkspace()}
  window.addEventListener('hashchange',followHash);
  return ()=>window.removeEventListener('hashchange',followHash);
 },[]);
 useEffect(()=>()=>pending.current?.abort(),[]);
 function invalidate(){pending.current?.abort();pending.current=null;setBusy(false);setQuote(null);setError('');}
 function edit(id:number,key:'quantity'|'unit_price',value:string){invalidate();setItems(old=>old.map(x=>x.id===id?{...x,[key]:value}:x));}
 function navigate(t:Tab){
  const hash='#'+t.toLowerCase();
  if(window.location.hash!==hash)window.history.pushState(null,'',hash);
  setTab(t);
  focusWorkspace();
 }
 const hasDraft=currency!=='PHP'||items.length!==1||items[0]?.quantity!==blankLine.quantity||items[0]?.unit_price!==blankLine.unit_price;
 function startNewDraft(){
  invalidate();
  setCurrency('PHP');
  setItems([{id:next.current++,...blankLine}]);
  navigate('Invoices');
 }
 async function calculate(event:FormEvent){
  event.preventDefault();invalidate();const controller=new AbortController();pending.current=controller;setBusy(true);
  const draft:Draft={currency,items:items.map(({quantity,unit_price})=>({quantity,unit_price}))};
  const timeout=window.setTimeout(()=>controller.abort(),8000);
  try{
   const response=await fetch('/api/v1/draft/quote',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(draft),signal:controller.signal,cache:'no-store',credentials:'omit'});
   if(!response.ok)throw Error(response.status===422?'Enter valid amounts and quantities.':'Calculation unavailable. Try again.');
   const value:unknown=await response.json();
   if(!isQuote(value,currency,items.length))throw Error('Invalid calculator response.');
   if(pending.current===controller)setQuote(value);
  }catch(e){if(pending.current===controller)setError(e instanceof Error&&e.name!=='AbortError'?e.message:'Calculation unavailable. Try again.');}
  finally{clearTimeout(timeout);if(pending.current===controller){pending.current=null;setBusy(false);}}
 }
 return <><a className="skip" href="#content" onClick={e=>{e.preventDefault();focusWorkspace()}}>Skip to content</a><WorkspaceHeader account={<Account user={user} openDraft={d=>{invalidate();setCurrency(d.currency);setItems(d.items.map(x=>({...x,id:next.current++})));navigate('Invoices')}}/>} onSearch={()=>actionsTrigger.current?.click()}/>
 <main id="content" tabIndex={-1} className="content">
 <div className="ribbon"><span className="dot"/><span>Draft preview only</span>{tab==='Templates'&&<span className="muted"> · Fictional data</span>}</div>
 {tab==='Home'&&<>
 <section className="hero">
  <div><p className="eyebrow">INVOICE STUDIO</p><h1>Your draft<br/>workspace.</h1><p>Build an itemized estimate and check the subtotal in your preferred currency.</p><NewDraftButton hasDraft={hasDraft} onStart={startNewDraft}/></div>
  <Aries/>
 </section>
 <section className="home-tools" aria-label="Workspace tools">
  <button onClick={()=>navigate('Templates')}><Icon tab="Templates"/><span><b>Template library</b><small>Explore layouts and sample PDFs</small></span><span className="outbound-arrow" aria-hidden="true"/></button>
  <button onClick={()=>navigate('Invoices')}><Icon tab="Invoices"/><span><b>Open invoice editor</b><small>Review quantities and unit prices</small></span><span className="outbound-arrow" aria-hidden="true"/></button>
 </section></>}
 {tab==='Invoices'&&<><div className="section-head"><div><p className="eyebrow">INVOICES / DRAFT</p><h1>Invoice draft</h1><p>Provisional estimate. Not an issued invoice.</p></div></div><form className="invoice" onSubmit={calculate}><section className="panel"><div className="section-head"><h2>Line items</h2><label className="currency">Currency<select value={currency} onChange={e=>{invalidate();setCurrency(e.target.value as Draft['currency']);}}>{['PHP','USD','EUR'].map(c=><option key={c}>{c}</option>)}</select></label></div>
 {items.map((item,i)=><div className="line" key={item.id}><span className="line-number">Item {i+1}</span><label>Quantity<input aria-label={'Quantity '+(i+1)} required inputMode="decimal" maxLength={10} value={item.quantity} onChange={e=>edit(item.id,'quantity',e.target.value)}/></label><label>Unit price<input aria-label={'Unit price '+(i+1)} required inputMode="decimal" maxLength={10} value={item.unit_price} onChange={e=>edit(item.id,'unit_price',e.target.value)}/></label>{items.length>1&&<button type="button" className="secondary remove" aria-label={'Remove line '+(i+1)} onClick={()=>{invalidate();setItems(old=>old.filter(x=>x.id!==item.id));}}>Remove</button>}</div>)}
 <button type="button" className="secondary" disabled={items.length>=50} onClick={()=>{invalidate();setItems(old=>[...old,{id:next.current++,...blankLine}]);}}>+ Add line</button></section>
 <section className="panel summary"><p className="eyebrow">PROVISIONAL SUBTOTAL</p><div role="status" className="total" data-testid="quote-total">{quote?quote.currency+' '+quote.subtotal:'Not calculated'}</div><p>Before taxes or discounts. No invoice number or payment obligation is created.</p>{error&&<p role="alert" className="error">{error}</p>}<button className="primary" disabled={busy} type="submit">{busy?'Calculating…':'Calculate draft'}</button>{user&&quote&&<SaveDraft key={JSON.stringify([currency,items])} draft={{currency,items:items.map(({quantity,unit_price})=>({quantity,unit_price}))}}/>}</section></form>{quote&&<DraftDetails quote={quote} items={items}/>}</>}
 {tab==='Templates'&&<TemplateLibrary/>}
 {tab==='Clients'&&<ClientDirectory user={user}/>}
 </main><div className="bottom"><WorkspaceTools navigate={navigate} triggerRef={actionsTrigger}/><nav aria-label="Primary">{tabs.map(t=><button key={t} aria-current={tab===t?'page':undefined} onClick={()=>navigate(t)}><Icon tab={t}/><span>{t}</span></button>)}</nav></div></>;
}
createRoot(document.getElementById('root')!).render(<StrictMode><Root/></StrictMode>);
