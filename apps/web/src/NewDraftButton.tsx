import {useRef} from 'react';
import {createPortal} from 'react-dom';

export function NewDraftButton({hasDraft,onStart}:{hasDraft:boolean;onStart:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null);
  function start(){
    dialog.current?.close();
    onStart();
  }
  return <>
    <button className="primary" onClick={()=>hasDraft?dialog.current?.showModal():onStart()}>
      New draft <span className="outbound-arrow" aria-hidden="true"/>
    </button>
    {createPortal(<dialog ref={dialog} aria-labelledby="new-draft-title" aria-describedby="new-draft-description">
      <h2 id="new-draft-title">Start a new draft?</h2>
      <p id="new-draft-description">Starting fresh replaces the line items and currency in your editor.</p>
      <div className="section-head">
        <button className="secondary" onClick={()=>dialog.current?.close()}>Keep current draft</button>
        <button className="primary" onClick={start}>Start new draft</button>
      </div>
    </dialog>,document.body)}
  </>;
}
