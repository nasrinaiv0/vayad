import {useEffect, useRef, useState} from 'react';
import {ArrowUp, CalendarClock, ChevronDown, Pencil, Plus, Trash} from 'lucide-react';
import {Icon} from '../../components/ui/primitives';
import {useDraft} from '../../lib/draft';
import {ACTIONS, PRESETS, RULE_LIMITS, checkCount, conditionFor, conditionLabel, dayLabel, labelFor,
  toAction, toAnchor, type Action, type ClauseModel, type StepModel} from './ruleModel';

interface RuleStepProps {
  step:StepModel; number:number; expanded:boolean;
  available:number; conflict:number;
  toggle:()=>void; change:(patch:Partial<StepModel>)=>void;
  nextKey:()=>number; remove:(()=>void)|undefined;
}

function Timing({step,number,change}:Pick<RuleStepProps,'step'|'number'|'change'>) {
  // A cleared input is temporary while replacing a value. Don't turn "before" into "after".
  const [empty,setEmpty]=useState(false);
  const days=Math.abs(step.offset);
  const direction=step.offset<0?'before':step.offset>0?'after':'on';
  const max=direction==='before'?60:120;
  const prefix='Step '+number+' ';
  return <>
    <h3 className="step-prompt">When should it run?</h3>
    <div className="field-row four rule-timing">
      <label className="field"><span className="field-label">Days</span>
        <input type="number" min={0} max={max} inputMode="numeric" aria-label={prefix+'days'}
          onBlur={()=>setEmpty(false)} value={empty?'':days} onChange={e=>{
            const field=e.currentTarget;
            setEmpty(!field.value);
            if(!field.value) return;
            const n=Math.min(max,Math.max(0,Math.trunc(field.valueAsNumber)));
            change({offset:direction==='before'?-n:n});
          }}/>
      </label>
      <label className="field"><span className="field-label">Before or after?</span>
        <select aria-label={prefix+'before or after'} value={direction} onChange={e=>{
          const n=days||1;
          change({offset:e.target.value==='before'?-Math.min(n,60):e.target.value==='after'?n:0});
        }}>
          <option value="before">Before</option><option value="on">On the day</option><option value="after">After</option>
        </select>
      </label>
      <label className="field"><span className="field-label">Which date?</span>
        <select aria-label={prefix+'anchor'} value={step.anchor} onChange={e=>change({anchor:toAnchor(e.target.value,step.anchor)})}>
          <option value="due_date">Due date</option><option value="issue_date">Issue date</option><option value="approval">Approval</option>
        </select>
      </label>
      <label className="field"><span className="field-label">What time?</span>
        <input type="time" aria-label={prefix+'local time'} value={step.time} onChange={e=>e.target.value && change({time:e.target.value})}/>
      </label>
    </div>
  </>;
}

function ActionPicker({label,name,value,onChange}:{
  label:string; name:string; value:Action; onChange:(value:Action)=>void;
}) {
  return <label className="field">
    <span className="field-label">{label}</span>
    <select aria-label={name} value={value} onChange={e=>onChange(toAction(e.target.value,value))}>
      {ACTIONS.map(a=><option key={a.value} value={a.value}>{a.label}</option>)}
    </select>
  </label>;
}

const holds:Readonly<Record<string,string>>={
  disputed:'a dispute',reply:'a reply',proof:'a payment proof under review',extension:'a request for more time',
};

function sentence(step:StepModel,clause:ClauseModel|undefined,currency:string) {
  const action=labelFor(clause?.then??step.otherwise).toLowerCase();
  const when=dayLabel(step)+' at '+step.time+', ';
  if(!clause) return when+action+(step.clauses.length?' if nothing matches.':'.');
  if(holds[clause.preset] && clause.then.startsWith('send_'))
    return when+holds[clause.preset]+' blocks the request to '+action+'.';
  const condition=conditionLabel(clause.preset,currency);
  return when+action+' if '+condition[0]!.toLowerCase()+condition.slice(1)+
    (clause.preset==='unpaid'?' and the contact is valid.':'.');
}

export function RuleStep(props:RuleStepProps) {
  const {step,number,change,toggle,expanded,nextKey,remove,available,conflict}=props;
  const {draft:{currency}}=useDraft();
  const unpaidIndex=step.clauses.findIndex(c=>c.preset==='unpaid');
  const [renaming,setRenaming]=useState(false);
  const [selected,setSelected]=useState<number|null>(null);
  const prefix='Step '+number+' ';
  const active=selected===0?undefined:step.clauses.find(c=>c.key===selected)
    ??step.clauses.find(c=>c.preset==='unpaid')??step.clauses[0];
  const nextFocus=useRef<number|null>(null);
  const choices=useRef<HTMLOListElement>(null);
  const add=useRef<HTMLButtonElement>(null);
  const nextCondition=step.clauses.length<RULE_LIMITS.clauses && PRESETS.find(p=>
    checkCount(p.condition)<=available && !step.clauses.some(c=>c.preset===p.id));
  useEffect(()=>{
    if(nextFocus.current===null)return;
    const target=choices.current?.querySelectorAll('select[data-condition]')[nextFocus.current];
    (target instanceof HTMLSelectElement?target:add.current)?.focus();
    nextFocus.current=null;
  },[step.clauses]);

  function update(clause:ClauseModel,patch:Partial<ClauseModel>) {
    setSelected(clause.key);
    change({clauses:step.clauses.map(c=>c.key===clause.key?{...c,...patch}:c)});
  }
  function removeCondition(index:number) {
    const remaining=step.clauses.filter((_,i)=>i!==index);
    nextFocus.current=index;
    setSelected(remaining[index]?.key??remaining.at(-1)?.key??0);
    change({clauses:remaining});
  }
  function moveUp(index:number) {
    if(index<1 || index>=step.clauses.length)return;
    const clauses=step.clauses.slice();
    const moved=clauses.splice(index,1)[0]!;
    clauses.splice(index-1,0,moved);
    nextFocus.current=index-1;
    setSelected(moved.key);
    change({clauses});
  }
  function addCondition() {
    if(!nextCondition)return;
    const key=nextKey();
    nextFocus.current=step.clauses.length;
    setSelected(key);
    change({clauses:[...step.clauses,{key,preset:nextCondition.id,then:'request_review'}]});
  }
  return <li className="card step">
    <div className="step-top">
      <button type="button" className="step-summary" aria-expanded={expanded}
        aria-controls={'rule-'+step.key} onClick={toggle}>
        <span className="step-index" aria-hidden="true">{number}</span>
        <span><strong>{step.name||'Untitled step'}</strong><small>{dayLabel(step)} · {step.time}</small></span>
        <Icon as={ChevronDown} size={17}/>
      </button>
      {expanded && <button type="button" className="icon-button" aria-label={'Edit step '+number+' name'} aria-expanded={renaming}
        onClick={()=>setRenaming(!renaming)}><Icon as={Pencil} size={16}/></button>}
    </div>
    <div id={'rule-'+step.key} className="step-fields" hidden={!expanded}>
      {renaming && <div className="step-head">
        <label className="field grow"><span className="field-label">Step name</span>
          <input aria-label={prefix+'name'} value={step.name} maxLength={80} onChange={e=>change({name:e.target.value})}/>
        </label>
      </div>}
      <Timing step={step} number={number} change={change}/>
      {conflict>=0 && <p className="inline-error" role="status">Same time as step {conflict+1}. Change the day or time.</p>}
      <div className="rule-sentence" aria-live="polite" aria-atomic="true">
        <Icon as={CalendarClock} size={17}/><span>{sentence(step,active,currency)}</span>
      </div>
      <div className="rule-heading">
        <h3 className="step-prompt">What should happen?</h3>
        <p>Vayad uses the first match. Paid invoices skip reminders.</p>
      </div>
      <ol className="clauses" ref={choices}>
        {step.clauses.map((clause,i)=><li key={clause.key} className="clause" onFocus={()=>setSelected(clause.key)}>
          <label className="field">
            <span className="field-label">{i===0?'Check first':'Next, check'}</span>
            <select data-condition="" aria-label={prefix+'condition '+(i+1)} value={clause.preset}
              onChange={e=>update(clause,{preset:e.target.value})}>
              {PRESETS.map(p=><option key={p.id} value={p.id} disabled={
                step.clauses.some(c=>c!==clause && c.preset===p.id) ||
                checkCount(p.condition)>available+checkCount(conditionFor(clause.preset).condition)
              }>{conditionLabel(p.id,currency)}</option>)}
            </select>
          </label>
          {i>0 && <button type="button" className="icon-button move-condition" title="Move up"
            aria-label={'Move condition '+(i+1)+' up in step '+number} onClick={()=>moveUp(i)}>
            <Icon as={ArrowUp} size={17}/>
          </button>}
          <ActionPicker label="If that’s true" name={prefix+'action '+(i+1)} value={clause.then} onChange={then=>update(clause,{then})}/>
          <button type="button" className="icon-button remove-condition" aria-label={'Remove condition '+(i+1)+' from step '+number}
            onClick={()=>removeCondition(i)}><Icon as={Trash} size={16}/></button>
          {unpaidIndex>=0 && unpaidIndex<i && <small className="condition-priority">
            “Money is still owed” can match first. Move this up to check it earlier.
          </small>}
        </li>)}
      </ol>
      <button ref={add} type="button" className="button add-condition" disabled={!nextCondition} onClick={addCondition}>
        <Icon as={Plus} size={17}/>Add condition
      </button>
      {!nextCondition && <p className="fine-print" role="status">
        {step.clauses.length>=RULE_LIMITS.clauses?'This step is full.':'This rule is full.'} Remove a condition to add another.
      </p>}
      <div onFocus={()=>setSelected(0)}>
        <ActionPicker label={step.clauses.length?'If nothing matches':'Every time'} name={prefix+'otherwise'} value={step.otherwise}
          onChange={otherwise=>{setSelected(0);change({otherwise});}}/>
      </div>
      {remove && <button type="button" className="button ghost remove-step" aria-label={'Remove step '+number} onClick={remove}>
        <Icon as={Trash} size={15}/>Remove step
      </button>}
    </div>
  </li>;
}
