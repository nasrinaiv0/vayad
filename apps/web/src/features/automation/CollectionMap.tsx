import {CalendarCheck,CalendarClock,CircleCheck,Clock,FolderOpen,GitBranch,ListChecks,MailClock,MessageCircle,Plus,UserPlus,Users} from 'lucide-react';
import {Icon} from '../../components/ui/primitives';
import type {components} from '../../schema';
import type {Options,Rule,Scope} from './collection';
import type {Outcome} from './WorkflowPreview';
import './collectionMap.css';

export type ClientIntent = 'people' | 'groups' | 'all';
export type Recipient = {id:string; group:boolean; name:string};
interface MapProps {
  rule: Rule; scope: Scope; options: Options; busy: boolean;
  matchedClient: string|undefined;
  held: boolean;
  folders: ()=>void; reminder: (index:number)=>void; clients: (intent:ClientIntent,recipient?:Recipient)=>void;
  decision: ()=>void; testPath: (path:Outcome)=>void;
  results: components['schemas']['SimulatedStep'][]|undefined;
}

// Keep the connector endpoints at the centres of 1–4 equal columns, even with larger text.
function Wires({count,stage,active}:{count:number; stage:1|2|3|4|5; active:(index:number)=>boolean}) {
  const join=stage===2 || stage===4;
  return <svg viewBox="0 0 340 22" preserveAspectRatio="none" data-stage={stage} className={join?'map-wires join':'map-wires'} aria-hidden="true">
    {Array.from({length:count},(_,i)=>{
      const x=340*(i+.5)/count;
      const sign=Math.sign(x-170);
      const d=sign===0?'M170 0V22':'M170 0V5 Q170 11 '+(170+sign*7)+' 11 H'+(x-sign*7)+' Q'+x+' 11 '+x+' 17 V22';
      return <g key={i}>
        <path vectorEffect="non-scaling-stroke" d={d}/>
        {active(i) && <path className="map-pulse" d={d} pathLength={100}/>}
      </g>;
    })}
  </svg>;
}

function selectedClients(scope:Scope, options:Options):Recipient[] {
  if(scope.all_clients) return [{name:'All eligible clients',id:'all',group:true}];
  return [
    ...(scope.client_ids??[]).map(id=>({id,group:false,name:options.clients.find(c=>c.id===id)?.name || 'Unavailable client · '+id.slice(-8)})),
    ...(scope.client_group_ids??[]).map(id=>({id,group:true,name:options.groups.find(g=>g.id===id)?.name || 'Unavailable group · '+id.slice(-8)})),
  ];
}

const dates=[
  {label:'3 days before',icon:CalendarClock},
  {label:'Due today',icon:CalendarCheck},
  {label:'7 days overdue',icon:Clock},
] as const;

const outcomes=[
  {path:'paid',label:'Paid in full',hint:'Stop',icon:CircleCheck},
  {path:'review',label:'Needs review',hint:'Hold',icon:MessageCircle},
  {path:'outstanding',label:'Still due',hint:'Day 30',icon:MailClock},
] as const;

export function CollectionMap({rule,scope,options,busy,matchedClient,held,folders,reminder,clients,decision,testPath,results}:MapProps) {
  const folderIDs=scope.folder_ids??[];
  const folder=scope.all_folders?'All folders':folderIDs.length===1 ?
    options.folders.find(f=>f.id===folderIDs[0])?.name??'1 folder':folderIDs.length?folderIDs.length+' folders':'Invoice folders';
  const selected=selectedClients(scope,options);
  const direct=selected.find(person=>!person.group && person.id===matchedClient);
  // A match through a group identifies the invoice's recipient, not which of
  // several overlapping groups included them. Show that person only once.
  const viaScope=matchedClient && !direct ? {
    id:matchedClient,group:false,name:options.clients.find(c=>c.id===matchedClient)?.name??'Invoice client',
  } : undefined;
  const shown=viaScope?[viaScope]:selected.slice(0,3);
  if(direct && !shown.includes(direct))shown[2]=direct;
  const columns=shown.length?shown.length+1:3;
  const path=held?'review':results?.[0]?.path;
  const timed=(index:number)=>!!results?.some(s=>s.step_index===index && !s.blocked_by_safety);
  const last=results?.find(s=>s.step_index===3);
  const lastHint=last?.blocked_by_safety==='missed run'?'Missed':
    last?.blocked_by_safety==='send limit reached'?'Limit met':
    last?.branch==='stopped'?'Stopped':last?.action==='stop'?'Stop on day 30':undefined;
  const included=(index:number)=>!!path && (matchedClient ?
    shown[index]?.id===matchedClient && !shown[index]?.group : index<(shown.length || columns));
  return <div role="group" data-path={path} aria-label="Invoice workflow" className="flow-path collection-map" inert={busy}>
    <button type="button" className="map-source" aria-haspopup="dialog" onClick={folders}>
      <Icon as={FolderOpen} size={26}/>
      <span>{folder!=='Invoice folders' && <span className="visually-hidden">Invoice folders, </span>}{folder}</span>
    </button>
    <Wires stage={1} count={dates.length} active={timed}/>
    <div role="group" aria-label="Reminder dates" className="map-timing">
      {dates.map(({label,icon},i)=><button key={label} type="button" aria-haspopup="dialog" title={rule.steps[i]!.name} onClick={()=>reminder(i)}>
        <Icon as={icon} size={20}/>
        <strong>{label}</strong>
        <small>{rule.steps[i]!.schedule.local_time}</small>
        <span className="visually-hidden">{rule.steps[i]!.name}</span>
        {i===0 && <span className="visually-hidden">Find invoices due in three days, {rule.timezone}</span>}
      </button>)}
    </div>
    <Wires stage={2} count={dates.length} active={timed}/>
    <Wires stage={3} count={columns} active={included}/>
    <div className="map-clients" role="group" aria-label="Clients and groups">
      {shown.length ? <>
        {shown.map((person,i)=><button key={(person.group?'g':'c')+person.id} type="button" aria-haspopup="dialog" title={person.name}
          aria-current={matchedClient && included(i)?'true':undefined}
          onClick={()=>viaScope?clients(scope.all_clients?'people':'groups'):
            person.id==='all'?clients('people'):clients(person.group?'groups':'people',person)}>
          <span className="map-avatar" aria-hidden="true">{person.group?<Icon as={Users} size={18}/>:Array.from(person.name.trim())[0]?.toUpperCase()}</span>
          <span className="map-client-name">{person.name}</span>
        </button>)}
        <button type="button" aria-haspopup="dialog" onClick={()=>clients('people')} >
          <span className="visually-hidden">Choose clients, </span><Icon as={Plus} size={22}/><span>{!viaScope && selected.length>shown.length?'+'+(selected.length-shown.length)+' more':'Edit'}</span>
        </button>
      </>:<>
        <button type="button" aria-haspopup="dialog" onClick={()=>clients('people')} aria-label="Choose clients"><Icon as={UserPlus} size={20}/>Clients</button>
        <button type="button" aria-haspopup="dialog" onClick={()=>clients('groups')}><Icon as={Users} size={20}/>Groups</button>
        <button type="button" aria-haspopup="dialog" onClick={()=>clients('all')}><Icon as={ListChecks} size={20}/>All clients</button>
      </>}
    </div>
    <Wires stage={4} count={columns} active={included}/>
    <button className="map-decision" type="button" aria-haspopup="dialog" onClick={decision}>
      <Icon as={GitBranch} size={19}/>Check payment &amp; replies
    </button>
    <Wires stage={5} count={outcomes.length} active={i=>path===outcomes[i]?.path}/>
    <div role="group" aria-label="Collection outcomes" className="map-outcomes">
      {outcomes.map(item=><button key={item.path} type="button" aria-haspopup="dialog" data-outcome={item.path}
        aria-current={path===item.path?'step':undefined} onClick={()=>testPath(item.path)}>
        <span className="outcome-icon"><Icon as={item.icon} size={19}/></span><strong>{item.label}</strong>
        <small>{item.path==='outstanding' && path===item.path && lastHint ? lastHint : item.hint}</small>
      </button>)}
    </div>
  </div>;
}
