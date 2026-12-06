import {useRef,useState,type Ref} from 'react';
import type {components} from './schema';

const actions = [
  {name:'Open invoice editor',tab:'Invoices'},
  {name:'Browse invoice templates',tab:'Templates'},
  {name:'Find a client',tab:'Clients'},
  {name:'Return to workspace home',tab:'Home'},
] as const;
type Tab=typeof actions[number]['tab'];

export function WorkspaceTools({navigate,triggerRef}:{navigate:(tab:Tab)=>void;triggerRef?:Ref<HTMLButtonElement>}){
  const dialog=useRef<HTMLDialogElement>(null);
  const [query,setQuery]=useState('');
  const [help,setHelp]=useState(false);
  const matches=actions.filter(action=>action.name.toLowerCase().includes(query.trim().toLowerCase()));
  function open(){
    setQuery('');
    setHelp(false);
    dialog.current?.showModal();
  }
  return <>
    <button ref={triggerRef} className="composer action-trigger" onClick={open} aria-label="Workspace actions">
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/></svg> Workspace actions
    </button>
    <dialog ref={dialog} aria-labelledby="action-title">
      <div className="section-head"><h2 id="action-title">{help?'Workspace help':'Workspace actions'}</h2><button className="secondary" onClick={()=>dialog.current?.close()}>Close</button></div>
      {help?<><dl className="help-topics">
        <dt>How do I prepare an estimate?</dt><dd>Open the invoice editor, choose a currency and add your line items. Select Calculate draft to review the subtotal and print the estimate.</dd>
        <dt>Where are my saved drafts?</dt><dd>Open Account to sign in and reopen your private drafts.</dd>
        <dt>How do I preview a template?</dt><dd>Open Templates and select a design. Free templates include a downloadable sample PDF.</dd>
      </dl><button className="secondary" onClick={()=>setHelp(false)}>Back to actions</button></>:<>
        <label className="search-label">Find an action<input autoFocus type="search" value={query} onChange={e=>setQuery(e.target.value)}/></label>
        <div className="action-list">{matches.map(action=><button key={action.tab} onClick={()=>{dialog.current?.close();navigate(action.tab)}}>{action.name}<span className="forward-arrow" aria-hidden="true"/></button>)}
          {'workspace help'.includes(query.trim().toLowerCase())&&<button onClick={()=>setHelp(true)}>Workspace help<span aria-hidden="true">?</span></button>}
          {!matches.length&&!'workspace help'.includes(query.trim().toLowerCase())&&<p role="status">No matching actions.</p>}
        </div>
      </>}
    </dialog>
  </>;
}

type Quote=components['schemas']['QuoteResult'];
type Items=components['schemas']['DraftQuote']['items'];
export function DraftDetails({quote,items}:{quote:Quote;items:Items}){
  const share=useRef<HTMLDialogElement>(null);
  const summary=useRef<HTMLTextAreaElement>(null);
  const [message,setMessage]=useState('');
  const text=['Vayad draft estimate',...items.map((item,index)=>
    `Item ${index+1}: ${item.quantity} × ${quote.currency} ${item.unit_price} = ${quote.currency} ${quote.line_totals[index]}`
  ),`Provisional subtotal: ${quote.currency} ${quote.subtotal}`,'Before taxes and discounts.'].join('\n');
  async function copy(){
    try{await navigator.clipboard.writeText(text);setMessage('Estimate copied.')}
    catch{summary.current?.focus();summary.current?.select();setMessage('Estimate selected. Use your device’s copy command.')}
  }
  async function shareEstimate(){
    try{await navigator.share({title:'Vayad draft estimate',text})}
    catch(error){if(!(error instanceof DOMException&&error.name==='AbortError'))setMessage('Sharing is unavailable. You can copy the estimate instead.')}
  }
  return <section className="panel breakdown" aria-label="Draft breakdown">
    <div className="section-head"><div><p className="eyebrow">DRAFT ESTIMATE</p><h2>Draft breakdown</h2></div>
      <button type="button" className="secondary" onClick={()=>{setMessage('');share.current?.showModal()}}>Share estimate</button></div>
    <dialog ref={share} aria-labelledby="share-title"><div className="section-head"><h2 id="share-title">Share estimate</h2><button className="secondary" onClick={()=>share.current?.close()}>Close</button></div>
      <label className="search-label">Estimate text<textarea ref={summary} readOnly rows={5} value={text}/></label>
      <div className="share-actions"><button className="primary" onClick={()=>void copy()}>Copy text</button>
        {typeof navigator.share==='function'&&<button className="secondary" onClick={()=>void shareEstimate()}>Share via device</button>}
        <button className="secondary" onClick={()=>{share.current?.close();window.print()}}>Print estimate</button></div>
      <p role="status">{message}</p>
    </dialog>
    <table><thead><tr><th>Item</th><th>Quantity</th><th>Unit price</th><th>Amount</th></tr></thead>
      <tbody>{items.map((item,index)=><tr key={index}><th scope="row">{index+1}</th><td>{item.quantity}</td><td>{item.unit_price}</td><td>{quote.currency} {quote.line_totals[index]}</td></tr>)}</tbody>
      <tfoot><tr><th colSpan={3} scope="row">Provisional subtotal</th><td>{quote.currency} {quote.subtotal}</td></tr></tfoot>
    </table>
    <p>Estimate before taxes and discounts. This document creates no payment obligation.</p>
  </section>;
}
