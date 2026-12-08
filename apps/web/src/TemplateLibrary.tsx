import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import type {components} from './schema';
import './templates.css';
import './template-tokens.css';
import {PaperSkeleton, TemplatesSkeleton} from './components/ui/Skeletons';

type Catalog=components['schemas']['Catalog'];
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
    setPreview(null);setPreviewFailed(false);
    fetch(base+'/'+encodeURIComponent(selected.id)+'/preview?orientation='+orientation,
      {signal:controller.signal,cache:'no-store',credentials:'same-origin'})
      .then(async r=>{if(!r.ok)throw Error();return await r.json() as Preview;})
      .then(value=>{if(!controller.signal.aborted)setPreview(value);})
      .catch(()=>{if(!controller.signal.aborted)setPreviewFailed(true);});
    return ()=>controller.abort();
  },[selected,orientation,previewRetry]);
  return <section className="template-library" aria-labelledby="template-title">
    <div className="page-header"><div className="page-title"><h1 id="template-title">Templates</h1><p>Professional invoice templates</p></div></div>
    {catalog&&<div className="library-controls">
      <label className="template-search">
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
        <input ref={searchInput} type="search" aria-label="Search templates" placeholder="Search templates or template ID" value={query} onChange={e=>setQuery(e.target.value)}/>
      </label>
      <div className="library-filters" role="group" aria-label="Filter templates">
        {(['all','free','premium'] as const).map(tier=><button type="button" key={tier} aria-pressed={filter===tier} onClick={()=>setFilter(tier)}>
          {tier==='all'?'All':tier==='free'?'Free':'Premium'} <span>{tier==='all'?templates.length:templates.filter(t=>t.tier===tier).length}</span>
        </button>)}
      </div>
    </div>}
    {catalog&&<div className="explore-banner"><div><small>Made for you</small><strong>Your own premium design</strong><span>Answer a few questions and Vayad creates an invoice design for your brand.</span>
      <a className="button primary small banner-cta" href="#welcome">Create my design</a></div>
      <span className="banner-art" aria-hidden="true">{[0,1,2].map(i=><span key={i} className="banner-sheet"><i/><b/><i/><i/><i/></span>)}</span></div>}
    {failure&&<div role="alert" className="library-notice">{failure} <button type="button" onClick={()=>setRetry(n=>n+1)}>Retry</button></div>}
    {!catalog&&!failure&&<TemplatesSkeleton/>}
    {catalog&&<p className="library-count" role="status">{visible.length===0?'No matching templates':visible.length+' '+(visible.length===1?'template':'templates')}</p>}
    {catalog&&!visible.length&&query&&<button type="button" className="secondary" onClick={()=>{setQuery('');searchInput.current?.focus()}}>Clear search</button>}
    {catalog&&selected&&<div className="library-layout">
      <div className="library-catalog" role="group" aria-label="Available design previews">
      {visible.map(t=>
        <button className="template-tile" type="button" key={t.id} ref={selected.id===t.id?selectedTile:undefined} aria-pressed={selected.id===t.id}
          onClick={()=>{setSelectedId(t.id);setJumpToPreview(true)}}>
          <span className={'tile-art '+t.design.layout+' '+t.id} aria-hidden="true">
            <span className="tile-mini"><i/><b>INVOICE</b><i/><i/><i/><strong>3,750.00</strong></span>
          </span>
          {/* The visible name and tier are the accessible name (WCAG 2.5.3), with "Preview" for context. */}
          <span className="tile-label"><span className="visually-hidden">Preview </span><strong>{t.name}</strong><small>{t.id} · {t.tier==='premium'?'Premium':'Free'}</small></span>
        </button>)}
      </div>
      <section className="library-preview" aria-labelledby="template-preview-heading">
        <div className="preview-toolbar"><h2 id="template-preview-heading" tabIndex={-1} ref={previewHeading}>{selected.name}</h2><label>Page layout <select value={orientation} onChange={e=>setOrientation(e.target.value as Orientation)}><option value="portrait">Portrait</option><option value="landscape">Landscape</option></select></label></div>

        <div className="preview-actions">
          {selected.tier==='free'?(
            <a className="sample-link" download="vayad-draft.pdf" href={base+'/'+encodeURIComponent(selected.id)+'/sample.pdf?orientation='+orientation}>Download sample PDF</a>
          ):(
            <>
              <p id="template-preview-access">This design is available for preview only.</p>
              <button type="button" className="primary" disabled aria-describedby="template-preview-access">Premium locked</button>
            </>
          )}
        </div>
        {previewFailed?<p role="alert">Preview unavailable. <button type="button" className="secondary" onClick={()=>setPreviewRetry(n=>n+1)}>Retry preview</button></p>:preview&&preview.template.id===selected?.id&&preview.orientation===orientation?<DocumentPreview preview={preview}/>:<PaperSkeleton label="Loading preview"/>}
        <button type="button" className="secondary back-to-templates" onClick={()=>{
          selectedTile.current?.focus({preventScroll:true});
          selectedTile.current?.scrollIntoView({block:'center'});
        }}>Back to templates</button>
      </section>
    </div>}
  </section>;
}
