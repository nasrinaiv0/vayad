import {StrictMode,useState,useRef,useEffect,type FormEvent} from 'react';
import {createRoot} from 'react-dom/client';
import type {components} from './schema';
import './styles.css';
type Draft=components['schemas']['DraftQuote'];
type Result=components['schemas']['QuoteResult'];
type Tab='Home'|'Invoices'|'Templates'|'Clients';
type Item={id:number;quantity:string;unit_price:string};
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
function App(){
 const [tab,setTab]=useState<Tab>('Home');
 const [items,setItems]=useState<Item[]>([{id:0,quantity:'1',unit_price:'0.00'}]);
 const next=useRef(1);
 const [currency,setCurrency]=useState<Draft['currency']>('PHP');
 const [quote,setQuote]=useState<Result|null>(null);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const pending=useRef<AbortController|null>(null);
 const [appearance,setAppearance]=useState<'system'|'light'|'dark'>('system');
 useEffect(()=>{document.documentElement.dataset.theme=appearance;},[appearance]);
 useEffect(()=>()=>pending.current?.abort(),[]);
 function invalidate(){pending.current?.abort();pending.current=null;setBusy(false);setQuote(null);setError('');}
 function edit(id:number,key:'quantity'|'unit_price',value:string){invalidate();setItems(old=>old.map(x=>x.id===id?{...x,[key]:value}:x));}
 function navigate(t:Tab){setTab(t);if(t!=='Invoices')invalidate();requestAnimationFrame(()=>document.getElementById('content')?.focus());}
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
 return <><a className="skip" href="#content">Skip to content</a><header className="top"><div className="brand"><div className="wordmark" aria-hidden="true">V</div><div><strong>Vayad</strong><small>Draft workspace</small></div></div><label className="appearance"><span>Theme</span><select aria-label="Theme" value={appearance} onChange={e=>setAppearance(e.target.value as typeof appearance)}><option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option></select></label></header>
 <main id="content" tabIndex={-1} className="content">
 <div className="ribbon"><span className="dot"/><span>Draft preview only</span><span className="muted"> · Fictional data</span></div>
 {tab==='Home'&&<><section className="hero"><div><p className="eyebrow">YOUR WORKSPACE</p><h1>Make billing<br/>feel effortless.</h1><p>Prepare a draft and check its amounts before issuing anything.</p><button className="primary" onClick={()=>navigate('Invoices')}>New draft <span aria-hidden="true">↗</span></button></div><div className="hero-mark" aria-hidden="true"><span>V</span><i/></div></section>
 <section aria-label="Example workspace overview" className="metrics">{[['Drafts','0'],['Issued','—'],['Collected','—']].map(([label,value])=><article key={label}><p>{label}</p><strong>{value}</strong><small>Preview</small></article>)}</section><section className="panel"><h2>Start with a draft</h2><p>Amounts are calculated by the Python service. Real accounts, issuance and payments are not enabled.</p><button className="secondary" onClick={()=>navigate('Invoices')}>Open invoice editor</button></section></>}
 {tab==='Invoices'&&<><div className="section-head"><div><p className="eyebrow">INVOICES / DRAFT</p><h1>Invoice draft</h1><p>Provisional estimate. Not an issued invoice.</p></div></div><form className="invoice" onSubmit={calculate}><section className="panel"><div className="section-head"><h2>Line items</h2><label className="currency">Currency<select value={currency} onChange={e=>{invalidate();setCurrency(e.target.value as Draft['currency']);}}>{['PHP','USD','EUR'].map(c=><option key={c}>{c}</option>)}</select></label></div>
 {items.map((item,i)=><div className="line" key={item.id}><span className="line-number">Item {i+1}</span><label>Quantity<input aria-label={'Quantity '+(i+1)} required inputMode="decimal" maxLength={10} value={item.quantity} onChange={e=>edit(item.id,'quantity',e.target.value)}/></label><label>Unit price<input aria-label={'Unit price '+(i+1)} required inputMode="decimal" maxLength={10} value={item.unit_price} onChange={e=>edit(item.id,'unit_price',e.target.value)}/></label>{items.length>1&&<button type="button" className="secondary remove" aria-label={'Remove line '+(i+1)} onClick={()=>{invalidate();setItems(old=>old.filter(x=>x.id!==item.id));}}>Remove</button>}</div>)}
 <button type="button" className="secondary" disabled={items.length>=50} onClick={()=>{invalidate();setItems(old=>[...old,{id:next.current++,quantity:'1',unit_price:'0.00'}]);}}>+ Add line</button></section>
 <section className="panel summary"><p className="eyebrow">PROVISIONAL SUBTOTAL</p><div role="status" className="total" data-testid="quote-total">{quote?quote.currency+' '+quote.subtotal:'Not calculated'}</div><p>Before taxes or discounts. No invoice number or payment obligation is created.</p>{error&&<p role="alert" className="error">{error}</p>}<button className="primary" disabled={busy} type="submit">{busy?'Calculating…':'Calculate draft'}</button></section></form></>}
 {tab==='Templates'&&<><h1>Templates</h1><p>Example layout direction only. Licensed templates are not yet available.</p><section className="panel"><h2>Simple invoice</h2><p>Clear item lines, readable totals.</p><button className="secondary" onClick={()=>navigate('Invoices')}>Use draft layout</button></section></>}
 {tab==='Clients'&&<><h1>Clients</h1><section className="panel"><h2>No real client records</h2><p>Client management requires verified account isolation and private storage. Do not enter personal information in this preview.</p></section></>}
 </main><div className="bottom"><div className="composer"><span aria-hidden="true">✦</span><span>AI assistant unavailable in preview</span></div><nav aria-label="Primary">{tabs.map(t=><button key={t} aria-current={tab===t?'page':undefined} onClick={()=>navigate(t)}><Icon tab={t}/><span>{t}</span></button>)}</nav></div></>;
}
createRoot(document.getElementById('root')!).render(<StrictMode><App/></StrictMode>);
