import {DispatchMark} from './components/ui/DispatchMark';
import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {ChevronDown, ChevronLeft, ChevronRight, Columns2, Download, FilePlus2, LayoutGrid, LockKeyhole, PencilLine} from 'lucide-react';
import type {components} from './schema';
import {ApiError, isObject} from './lib/api';
import {personalRequest} from './lib/personalRecords';
import {catalogTemplateFromReference, type CatalogTemplate} from './lib/catalogTemplate';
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

const pendingKey = 'vayad.template.selection';

// Persist only public catalog coordinates through sign-in. Never auto-apply a template.
function rememberedChoice() {
  try { return catalogTemplateFromReference(JSON.parse(sessionStorage.getItem(pendingKey) ?? 'null')); }
  catch { return undefined; }
}

function UseTemplate({design, orientation, owner, onUse, onAccess, accessLabel}: {
  design: Catalog['templates'][number]; orientation: Orientation; owner: string | null;
  onUse: (template: CatalogTemplate) => void; onAccess: () => void; accessLabel: string;
}) {
  const applying = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => () => applying.current?.abort(), []);
  const template = catalogTemplateFromReference({id: design.id, orientation});
  if (!template || design.tier !== 'free') return <p>Preview only</p>;
  async function apply(choice: CatalogTemplate) {
    if (applying.current) return;
    if (!owner) {
      try { sessionStorage.setItem(pendingKey, JSON.stringify({id: choice.id, orientation})); } catch { /* Optional convenience. */ }
      onAccess();
      return;
    }
    const controller = new AbortController();
    applying.current = controller;
    setBusy(true);
    setError('');
    try {
      await personalRequest(owner, base + '/' + encodeURIComponent(choice.id) + '/apply', 'POST',
        (value): value is Catalog['templates'][number] => isObject(value) && value.can_apply === true &&
          value.id === choice.id && value.tier === 'free' && value.name === choice.name &&
          isObject(value.design) && value.design.layout === choice.layout && value.design.accent === design.design.accent,
        controller.signal, {});
      if (controller.signal.aborted) return;
      try { sessionStorage.removeItem(pendingKey); } catch { /* Optional convenience. */ }
      onUse(choice);
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof ApiError && cause.status === 401
        ? 'Sign in again to use this design.' : 'Could not apply this template. Your draft is unchanged. Try again.');
    } finally {
      applying.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return <>
    <button type="button" className="button primary block" disabled={busy} onClick={() => void apply(template)}>
      {busy ? <DispatchMark mode="plane"/> : <FilePlus2 size={17} aria-hidden="true"/>}{busy ? 'Preparing invoice…' : owner ? 'Use for invoice' : accessLabel}
    </button>
    {error && <p role="alert">{error}</p>}
    <a className="link-button sample-download" download="vayad-draft.pdf" href={base+'/'+encodeURIComponent(design.id)+'/sample.pdf?orientation='+orientation}>
      <Download size={15} aria-hidden="true"/>Download sample PDF
    </a>
  </>;
}

export function TemplateLibrary({onSetup, owner, onUse, onAccess, accessLabel}: {
  onSetup: () => void; owner: string | null; onUse: (template: CatalogTemplate) => void;
  onAccess: () => void; accessLabel: string;
}){
  const [remembered] = useState(rememberedChoice);
  const [catalog,setCatalog]=useState<Catalog|null>(null);
  const [selectedId,setSelectedId]=useState<string|null>(remembered?.id ?? null);
  const [query,setQuery]=useState('');
  const [gridView,setGridView]=useState(false);
  const catalogStrip=useRef<HTMLDivElement>(null);
  const [jumpToPreview,setJumpToPreview]=useState(false);
  const previewHeading=useRef<HTMLHeadingElement>(null);
  const selectedTile=useRef<HTMLButtonElement>(null);
  const searchInput=useRef<HTMLInputElement>(null);
  const [preview,setPreview]=useState<Preview|null>(null);
  const [orientation,setOrientation]=useState<Orientation>(remembered?.orientation ?? 'portrait');
  const [filter,setFilter]=useState<'all'|'free'|'premium'>('all');
  const [failure,setFailure]=useState('');
  const [previewFailed,setPreviewFailed]=useState(false);
  const [previewRetry,setPreviewRetry]=useState(0);
  const [retry,setRetry]=useState(0);
  const templates=catalog?.templates??[];
  const term=query.trim().toLocaleLowerCase();
  const matching=templates.filter(t=>(t.name+' '+t.id).toLocaleLowerCase().includes(term));
  const visible=filter==='all'?matching:matching.filter(t=>t.tier===filter);
  const selected=visible.find(t=>t.id===selectedId)??visible[0];
  const selectedIndex=selected?visible.indexOf(selected):-1;
  const previous=visible[selectedIndex-1];
  const next=visible[selectedIndex+1];
  useLayoutEffect(()=>{
    // Keep the selected tile in view without moving the document during comparison.
    const strip=catalogStrip.current;
    const tile=selectedTile.current;
    if(!strip||!tile)return;
    const bounds=strip.getBoundingClientRect();
    const item=tile.getBoundingClientRect();
    if(strip.scrollWidth>strip.clientWidth&&(item.left<bounds.left+4||item.right>bounds.right-4)){
      strip.scrollLeft+=item.left-bounds.left+(item.width-bounds.width)/2;
    }
    if(strip.scrollHeight>strip.clientHeight&&(item.top<bounds.top+4||item.bottom>bounds.bottom-4)){
      strip.scrollTop+=item.top-bounds.top+(item.height-bounds.height)/2;
    }
  },[selected,selectedIndex,gridView]);
  useLayoutEffect(()=>{
    if(!jumpToPreview)return;
    previewHeading.current?.focus({preventScroll:true});
    previewHeading.current?.closest('.library-preview')?.scrollIntoView({block:'start'});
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
    <div className="page-header"><div className="page-title"><h1 id="template-title">Templates</h1><p>Choose a design, create an invoice and preview its email schedule.</p></div></div>
    {catalog&&<div className="library-controls">
      <label className="template-search">
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
        <input ref={searchInput} type="search" aria-label="Search templates" placeholder="Template name or ID" value={query} onChange={e=>setQuery(e.target.value)}/>
      </label>
    </div>}
    {failure&&<div role="alert" className="library-notice">{failure} <button type="button" onClick={()=>setRetry(n=>n+1)}>Retry</button></div>}
    {!catalog&&!failure&&<TemplatesSkeleton/>}
    {catalog&&<div className="library-results">
      <label className="period filter-select">
        <span className="visually-hidden">Template type</span>
        <select value={filter} onChange={e=>setFilter(e.target.value as typeof filter)}>
          <option value="all">All templates ({matching.length})</option>
          <option value="free">Free ({matching.filter(t=>t.tier==='free').length})</option>
          <option value="premium">Premium ({matching.filter(t=>t.tier==='premium').length})</option>
        </select>
        <ChevronDown size={15} aria-hidden="true"/>
      </label>
      {visible.length>1&&<button type="button" className="link-button catalog-toggle" aria-controls="template-results" onClick={()=>setGridView(v=>!v)}>
        {gridView?<Columns2 size={16} aria-hidden="true"/>:<LayoutGrid size={16} aria-hidden="true"/>}
        {gridView?'Compact view':'Grid view'}
      </button>}
    </div>}
    {catalog&&<p className={visible.length?'visually-hidden':'library-count'} role="status">
      {visible.length===0?'No matching templates':visible.length+' '+(visible.length===1?'template':'templates')}
    </p>}
    {catalog&&!visible.length&&query&&<button type="button" className="link-button" onClick={()=>{setQuery('');searchInput.current?.focus()}}>Clear search</button>}
    {catalog&&selected&&<div className="library-layout">
      <div ref={catalogStrip} id="template-results" className={gridView?'library-catalog':'library-catalog compact'} role="group" aria-label="Available design previews">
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
        <div className="preview-switcher">
          <div aria-live="polite" aria-atomic="true">
            <span>Preview {selectedIndex+1} of {visible.length}</span>
            <h2 id="template-preview-heading" tabIndex={-1} ref={previewHeading}>{selected.name}</h2>
          </div>
          {visible.length>1&&<div className="preview-arrows">
            <button type="button" aria-label="Previous template" disabled={!previous} onClick={()=>previous&&setSelectedId(previous.id)}><ChevronLeft aria-hidden="true" size={19}/></button>
            <button type="button" aria-label="Next template" disabled={!next} onClick={()=>next&&setSelectedId(next.id)}><ChevronRight aria-hidden="true" size={19}/></button>
          </div>}
        </div>
        <div className="preview-toolbar"><label>Page layout <select value={orientation} onChange={e=>setOrientation(e.target.value as Orientation)}><option value="portrait">Portrait</option><option value="landscape">Landscape</option></select></label></div>

        <div className="preview-actions">
          {selected.tier==='free'?(
            <UseTemplate key={selected.id+orientation} design={selected} orientation={orientation}
              owner={owner} onUse={onUse} onAccess={onAccess} accessLabel={accessLabel}/>
          ):(
            <p><LockKeyhole size={15} aria-hidden="true"/>Premium design · Preview only</p>
          )}
        </div>
        {previewFailed?<p role="alert">Preview unavailable. <button type="button" className="button secondary" onClick={()=>setPreviewRetry(n=>n+1)}>Retry preview</button></p>:preview&&preview.template.id===selected?.id&&preview.orientation===orientation?<DocumentPreview preview={preview}/>:<PaperSkeleton label="Loading preview"/>}
        <button type="button" className="link-button back-to-templates" onClick={()=>{
          selectedTile.current?.focus({preventScroll:true});
          selectedTile.current?.scrollIntoView({block:'center',inline:'nearest'});
        }}>Back to templates</button>
      </section>
    </div>}
    {catalog&&<button type="button" className="link-button custom-design" onClick={onSetup}><PencilLine size={16} aria-hidden="true"/>Create my design</button>}
  </section>;
}
