import {useEffect,useState} from 'react';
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
  const [selected,setSelected]=useState<Selection|null>(null);
  const [preview,setPreview]=useState<Preview|null>(null);
  const [orientation,setOrientation]=useState<Orientation>('portrait');
  const [filter,setFilter]=useState<'all'|'free'|'premium'>('all');
  const [failure,setFailure]=useState('');
  const [notice,setNotice]=useState('');
  const [applied,setApplied]=useState<string|null>(null);
  const [retry,setRetry]=useState(0);
  useEffect(()=>{
    const controller=new AbortController();
    setFailure('');
    fetch(base,{signal:controller.signal,cache:'no-store',credentials:'same-origin'})
      .then(async r=>{if(!r.ok)throw Error();return await r.json() as Catalog;})
      .then(data=>{if(controller.signal.aborted)return;setCatalog(data);setSelected(data.templates.find(t=>t.tier==='free')??null);})
      .catch(()=>{if(!controller.signal.aborted)setFailure('Template library unavailable. Please retry.');});
    return ()=>controller.abort();
  },[retry]);
  useEffect(()=>{
    if(!selected)return;
    const controller=new AbortController();
    setPreview(null);setFailure('');setNotice('');
    fetch(base+'/'+encodeURIComponent(selected.id)+'/preview?orientation='+orientation,
      {signal:controller.signal,cache:'no-store',credentials:'same-origin'})
      .then(async r=>{if(!r.ok)throw Error();return await r.json() as Preview;})
      .then(value=>{if(!controller.signal.aborted)setPreview(value);})
      .catch(()=>{if(!controller.signal.aborted)setFailure('Preview unavailable. Choose a template or retry.');});
    return ()=>controller.abort();
  },[selected,orientation]);
  async function apply(){
    if(!selected?.can_apply)return;
    const id=selected.id;
    setNotice('');
    try{
      const response=await fetch(base+'/'+encodeURIComponent(id)+'/apply',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}',credentials:'same-origin',cache:'no-store'});
      if(!response.ok)throw Error();
      const value=await response.json() as Selection;
      if(value.id!==id||!value.can_apply)throw Error();
      setApplied(id);setNotice('Template authorization verified. Draft integration remains provisional.');
    }catch{setApplied(null);setNotice('Template selection denied. Refresh your account access.');}
  }
  return <section className="template-library" aria-labelledby="template-title">
    <div className="library-heading"><div><p className="eyebrow">DESIGN COLLECTION</p><h1 id="template-title">Make every invoice yours.</h1><p>10 essentials. 20 premium designs. 70 reserved for future approval.</p></div><span className="library-pill">Draft collection</span></div>
    <p className="library-notice">Fictional previews only. A verified workspace is required to apply a template to real invoice data.</p>
    <div className="library-filters" role="group" aria-label="Filter templates">
      {(['all','free','premium'] as const).map(value=><button type="button" key={value} aria-pressed={filter===value} onClick={()=>setFilter(value)}>{value==='all'?'All 30':value==='free'?'Free 10':'Premium 20'}</button>)}
    </div>
    {failure&&<div role="alert" className="library-notice">{failure} <button type="button" onClick={()=>setRetry(n=>n+1)}>Retry</button></div>}
    {!catalog&&!failure&&<p role="status">Loading template collection…</p>}
    {catalog&&<div className="library-layout">
      <div className="library-catalog" aria-label="Available design previews">
      {catalog.templates.filter(t=>filter==='all'||filter===t.tier).map(t=>
        <button className="template-tile" type="button" key={t.id} aria-pressed={selected?.id===t.id}
          aria-label={'Preview '+t.name+(t.tier==='premium'?' (premium)':' (free)')}
          onClick={()=>setSelected(t)}>
          <span className={'tile-art '+t.design.layout+' '+t.id} aria-hidden="true">
            <span className="tile-mini"><i/><b>INVOICE</b><i/><i/><i/><strong>3,750.00</strong></span>
          </span>
          <span className="tile-label"><strong>{t.name}</strong><small>{t.id} · {t.tier==='premium'?'Premium':'Free'}</small></span>
        </button>)}
      </div>
      <div className="library-preview">
        <div className="preview-toolbar"><h2>{selected?.name??'Choose a preview'}</h2><label>Page layout <select value={orientation} onChange={e=>setOrientation(e.target.value as Orientation)}><option value="portrait">Portrait</option><option value="landscape">Landscape</option></select></label></div>

        {selected&&<div className="preview-actions">
          <p>{selected.tier==='premium'&&!selected.can_apply?'Premium subscription required to apply or export this design.':!selected.can_apply?'Sign in to apply this design to your invoice.':'Verified account access.'}</p>
          <button type="button" className="primary" onClick={()=>void apply()} disabled={!selected.can_apply}>{applied===selected.id?'Authorization verified':selected.tier==='premium'&&!selected.can_apply?'Premium locked':'Apply template'}</button>
          {(selected.tier==='free'||selected.can_apply)&&<a className="sample-link" download="vayad-draft.pdf" href={base+'/'+encodeURIComponent(selected.id)+'/sample.pdf?orientation='+orientation}>Download sample PDF</a>}
          {notice&&<p role="status">{notice}</p>}
        </div>}
        {preview&&preview.template.id===selected?.id&&preview.orientation===orientation?<DocumentPreview preview={preview}/>:<p role="status">Loading preview…</p>}
      </div>
    </div>}
  </section>;
}
