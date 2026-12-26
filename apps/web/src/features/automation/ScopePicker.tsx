import {useState} from 'react';
import {SearchField} from '../../components/ui/primitives';
import {missingChoices,type ChoiceKind,type Options} from './collection';
import {useOperation} from './useOperation';

const labels={folders:'Folders',clients:'Clients',groups:'Client groups',connections:'Senders'};
const normalize=(text:string)=>text.trim().normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase();
export type LoadChoices=(kind:ChoiceKind,signal:AbortSignal)=>Promise<void>;
/** Whose clients these are. A person's own account has no groups or folders. */
export type Whose='business'|'own'|'nobody';
export type ChoiceSource={options:Options;loadChoices:LoadChoices;whose:Whose};

export function MoreChoices({kind,source}:{kind:ChoiceKind;source:ChoiceSource}) {
  const {busy,run,error}=useOperation();
  if(source.options.next[kind]===undefined)return null;
  return <>
    {error && <p role="alert">{error}</p>}
    <button type="button" className="link-button scope-more" disabled={busy}
      onClick={()=>void run(signal=>source.loadChoices(kind,signal))}>
      {busy?'Loading…':'Load more '+labels[kind].toLowerCase()}
    </button>
  </>;
}

function NoChoices({unit,whose}:{unit:string;whose:Whose}) {
  if(whose==='business')return <p className="fine-print">No {unit} available here.</p>;
  if(whose==='nobody')return <p className="fine-print">Sign in to choose from your own clients.</p>;
  return <p className="fine-print">You have no clients yet. <a href="#clients">Add your first client</a></p>;
}

type PickerProps={
  kind:Exclude<ChoiceKind,'connections'>; source:ChoiceSource;
  selected:string[]; change:(ids:string[])=>void;
};

export function ScopePicker({kind,source,selected,change}:PickerProps) {
  const [query,search]=useState('');
  const [onlySelected,filter]=useState(false);
  const choices=source.options[kind];
  const more=source.options.next[kind]!==undefined;
  const label=labels[kind];
  const unit=label.toLowerCase();
  const unavailable=missingChoices(choices,selected);
  if(source.options.waiting)return <p className="fine-print" role="status">Loading {unit}…</p>;
  if(!choices.length && !unavailable.length && !more)return <NoChoices unit={unit} whose={source.whose}/>;
  const many=choices.length>8 || more;
  const term=normalize(query);
  const checked=new Set(selected);
  const filtered=onlySelected && checked.size>0;
  const matches=choices.filter(c=>(!filtered || checked.has(c.id)) && (!term || normalize(c.name).includes(term)));
  const maximum=checked.size>=100;
  const toggle=(id:string)=>{
    if(maximum && !checked.has(id))return;
    const next=checked.has(id)?selected.filter(key=>key!==id):[...selected,id];
    if(!next.length)filter(false);
    change(next);
  };
  return <fieldset className="scope-list">
    <legend>{label}</legend>
    {many && <>
      <div className="scope-tools">
        <span role="status">{checked.size} of 100 selected</span>
        <button type="button" className="link-button" disabled={!checked.size} aria-pressed={filtered}
          onClick={()=>filter(!filtered)}>{filtered?'Show all':'Show selected'}</button>
      </div>
      <div onKeyDown={event=>{if(event.key==='Enter' && event.target instanceof HTMLInputElement)event.preventDefault();}}>
        <SearchField label={'Search '+unit} value={query} onChange={search}
          placeholder={'Search '+(more?'loaded ':'')+unit}/>
      </div>
    </>}
    {unavailable.map(id=><label key={id}><input type="checkbox" checked
      onChange={()=>toggle(id)}/>Unavailable · {id.slice(-8)}</label>)}
    {maximum && <p className="fine-print">Remove a selection to add another.</p>}
    <div className="scope-choices">
      {matches.map(c=><label key={c.id}>
        <input type="checkbox" checked={checked.has(c.id)} disabled={maximum && !checked.has(c.id)}
          onChange={()=>toggle(c.id)}/><bdi>{c.name}</bdi>
      </label>)}
      {!matches.length && <p className="fine-print" role="status">
        {more && !filtered?'No match in the loaded '+unit+'.':'No matches.'}
      </p>}
    </div>
    {!filtered && <MoreChoices kind={kind} source={source}/>}
  </fieldset>;
}
