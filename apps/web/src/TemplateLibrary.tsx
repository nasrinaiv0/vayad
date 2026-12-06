import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import type {components} from './schema';
import './templates.css';
import './template-tokens.css';

type Catalog=components['schemas']['Catalog'];
type Selection=components['schemas']['Selection'];
type Preview=components['schemas']['Preview'];
type Orientation=Preview['orientation'];
const base='/api/v1/templates';

function DocumentPreview({preview}:{preview:Preview}){
  const {template,draft,orientation}=preview;
  return <article className={'invoice-paper '+template.design.layout+' '+orientation+' '+template.id} aria-label="Fictional invoice preview">
    <div className="paper-brand">VAYAD / {template.name}</div>
    <div className="paper-heading"><div><h3>Invoice</h3><p>Draft · not a tax invoice</p></div><span>{draft.reference}</span></div>
    <div className="paper-parties"><div><small>FROM</small><strong>{draft.seller}</strong></div><div><small>BILL TO</small><strong>{draft.client}</strong></div></div>
    <table><thead><tr><th scope="col">Description</th><th scope="col">Qty</th><th scope="col">Rate</th><th scope="col">Amount</th></tr></thead>
      <tbody>{draft.items.map((item,i)=><tr key={i}><td>{item.description}</td><td>{item.quantity}</td><td>{item.unit_price}</td><td>{preview.line_totals[i]}</td></tr>)}</tbody></table>
    <dl className="paper-totals"><div><dt>Subtotal</dt><dd>{draft.currency} {preview.subtotal}</dd></div><div><dt>Manual tax</dt><dd>{draft.currency} {preview.tax}</dd></div><div><dt>Draft total</dt><dd>{draft.currency} {preview.total}</dd></div></dl>
    <p className="paper-notes">{draft.notes}</p>
  </article>;
}

export function TemplateLibrary(){
  const [catalog,setCatalog]=useState<Catalog|null>(null);
  const [selectedId,setSelectedId]=useState<string|null>(null);
  const [query,setQuery]=useState('');
  const [jumpToPreview,setJumpToPreview]=useState(false);
  const previewHeading=useRef<HTMLHeadingElement>(null);
  const selectedTile=useRef<HTMLButtonElement>(null);
  const searchInput=useRef<HTMLInputElement>(null);
  const [preview,setPreview]=useState<Preview|null>(null);
  const [orientation,setOrientation]=useState<Orientation>('portrait');
  const [filter,setFilter]=useState<'all'|'free'|'premium'>('all');
  const [failure,setFailure]=useState('');
  const [previewFailed,setPreviewFailed]=useState(false);
  const [previewRetry,setPreviewRetry]=useState(0);
  const [notice,setNotice]=useState<{id:string;text:string}|null>(null);
  const [applied,setApplied]=useState<string|null>(null);
  const [retry,setRetry]=useState(0);
  const templates=catalog?.templates??[];
  const term=query.trim().toLocaleLowerCase();
  const visible=templates.filter(t=>(filter==='all'||filter===t.tier) &&
    (t.name+' '+t.id).toLocaleLowerCase().includes(term));
  const selected=visible.find(t=>t.id===selectedId)??visible[0];
  useLayoutEffect(()=>{
    if(!jumpToPreview)return;
    previewHeading.current?.focus({preventScroll:true});
    previewHeading.current?.scrollIntoView({block:'start'});
    setJumpToPreview(false);
  },[jumpToPreview]);
  useEffect(()=>{
    const controller=new AbortController();
    setFailure('');
    fetch(base,{signal:controller.signal,cache:'no-store',credentials:'same-origin'})
      .then(async r=>{if(!r.ok)throw Error();return await r.json() as Catalog;})
      .then(data=>{if(controller.signal.aborted)return;setCatalog(data);})
      .catch(()=>{if(!controller.signal.aborted)setFailure('Template library unavailable. Please retry.');});
    return ()=>controller.abort();
  },[retry]);
  useEffect(()=>{
    if(!selected)return;
    const controller=new AbortController();
    setPreview(null);setPreviewFailed(false);setNotice(null);
    fetch(base+'/'+encodeURIComponent(selected.id)+'/preview?orientation='+orientation,
      {signal:controller.signal,cache:'no-store',credentials:'same-origin'})
      .then(async r=>{if(!r.ok)throw Error();return await r.json() as Preview;})
      .then(value=>{if(!controller.signal.aborted)setPreview(value);})
      .catch(()=>{if(!controller.signal.aborted)setPreviewFailed(true);});
    return ()=>controller.abort();
  },[selected,orientation,previewRetry]);
  async function apply(){
    if(!selected?.can_apply)return;
    const id=selected.id;
    setNotice(null);
    try{
      const response=await fetch(base+'/'+encodeURIComponent(id)+'/apply',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}',credentials:'same-origin',cache:'no-store'});
      if(!response.ok)throw Error();
      const value=await response.json() as Selection;
      if(value.id!==id||!value.can_apply)throw Error();
      setApplied(id);setNotice({id,text:'Template authorization verified.'});
    }catch{setApplied(null);setNotice({id,text:'Template selection denied. Refresh your account access.'});}
  }
  return <section className="template-library" aria-labelledby="template-title">
    <div className="library-heading"><h1 id="template-title">Template library</h1><p>Preview a design or download a free sample invoice.</p></div>
    {catalog&&<div className="library-controls">
      <label className="template-search">
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/></svg>
        <input ref={searchInput} type="search" aria-label="Search templates" placeholder="Search by name or template ID" value={query} onChange={e=>setQuery(e.target.value)}/>
      </label>
      <div className="library-filters" role="group" aria-label="Filter templates">
        {(['all','free','premium'] as const).map(tier=><button type="button" key={tier} aria-pressed={filter===tier} onClick={()=>setFilter(tier)}>
          {tier==='all'?'All':tier==='free'?'Free':'Premium'} <span>{tier==='all'?templates.length:templates.filter(t=>t.tier===tier).length}</span>
        </button>)}
      </div>
    </div>}
    {failure&&<div role="alert" className="library-notice">{failure} <button type="button" onClick={()=>setRetry(n=>n+1)}>Retry</button></div>}
    {!catalog&&!failure&&<p role="status">Loading template collection…</p>}
    {catalog&&<p className="library-count" role="status">{visible.length===0?'No matching templates':visible.length+' '+(visible.length===1?'template':'templates')}</p>}
    {catalog&&!visible.length&&query&&<button type="button" className="secondary" onClick={()=>{setQuery('');searchInput.current?.focus()}}>Clear search</button>}
    {catalog&&selected&&<div className="library-layout">
      <div className="library-catalog" role="group" aria-label="Available design previews">
      {visible.map(t=>
        <button className="template-tile" type="button" key={t.id} ref={selected.id===t.id?selectedTile:undefined} aria-pressed={selected.id===t.id}
          aria-label={'Preview '+t.name+(t.tier==='premium'?' (premium)':' (free)')}
          onClick={()=>{setSelectedId(t.id);setJumpToPreview(true)}}>
          <span className={'tile-art '+t.design.layout+' '+t.id} aria-hidden="true">
            <span className="tile-mini"><i/><b>INVOICE</b><i/><i/><i/><strong>3,750.00</strong></span>
          </span>
          <span className="tile-label"><strong>{t.name}</strong><small>{t.id} · {t.tier==='premium'?'Premium':'Free'}</small></span>
        </button>)}
      </div>
      <section className="library-preview" aria-labelledby="template-preview-heading">
        <div className="preview-toolbar"><h2 id="template-preview-heading" tabIndex={-1} ref={previewHeading}>{selected.name}</h2><label>Page layout <select value={orientation} onChange={e=>setOrientation(e.target.value as Orientation)}><option value="portrait">Portrait</option><option value="landscape">Landscape</option></select></label></div>

        <div className="preview-actions">
          <p>{selected.tier==='premium'&&!selected.can_apply?'Premium subscription required to apply or export this design.':!selected.can_apply?'Sign in to apply this design to your invoice.':'Verified account access.'}</p>
          <button type="button" className="primary" onClick={()=>void apply()} disabled={!selected.can_apply}>{applied===selected.id?'Authorization verified':selected.tier==='premium'&&!selected.can_apply?'Premium locked':'Apply template'}</button>
          {(selected.tier==='free'||selected.can_apply)&&<a className="sample-link" download="vayad-draft.pdf" href={base+'/'+encodeURIComponent(selected.id)+'/sample.pdf?orientation='+orientation}>Download sample PDF</a>}
          {notice?.id===selected.id&&<p role="status">{notice.text}</p>}
        </div>
        {previewFailed?<p role="alert">Preview unavailable. <button type="button" className="secondary" onClick={()=>setPreviewRetry(n=>n+1)}>Retry preview</button></p>:preview&&preview.template.id===selected?.id&&preview.orientation===orientation?<DocumentPreview preview={preview}/>:<p role="status">Loading preview…</p>}
        <button type="button" className="secondary back-to-templates" onClick={()=>{
          selectedTile.current?.focus({preventScroll:true});
          selectedTile.current?.scrollIntoView({block:'center'});
        }}>Back to templates</button>
      </section>
    </div>}
  </section>;
}
