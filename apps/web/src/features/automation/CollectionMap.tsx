import {CalendarCheck,CalendarClock,Clock,FolderOpen,ListChecks,Plus,UserPlus,Users} from 'lucide-react';
import {Icon} from '../../components/ui/primitives';
import type {Options,Rule,Scope} from './collection';
import './collectionMap.css';

export type ClientIntent = 'people' | 'groups' | 'all';
export type Recipient = {id:string; group:boolean; name:string};
interface MapProps {
  rule: Rule; scope: Scope; options: Options; busy: boolean;
  folders: ()=>void; reminder: (index:number)=>void; clients: (intent:ClientIntent,recipient?:Recipient)=>void;
  review: ()=>void;
}

// Keep the connector endpoints at the centres of 1–4 equal columns, even with larger text.
function Wires({count,stage,tracked=count}:{count:number; stage:1|2|3|4; tracked?:number}) {
  const join=stage===2 || stage===4;
  return <svg viewBox="0 0 100 28" preserveAspectRatio="none" data-stage={stage} className={join?'map-wires join':'map-wires'} aria-hidden="true">
    {Array.from({length:count},(_,i)=>{
      const x=100*(i+.5)/count;
      const sign=Math.sign(x-50);
      const d=sign===0?'M50 0V28':'M50 0V7 Q50 13 '+(50+sign*3)+' 13 H'+(x-sign*3)+' Q'+x+' 13 '+x+' 20 V28';
      return <g key={i}>
        <path vectorEffect="non-scaling-stroke" d={d}/>
        {i<tracked && <path className="map-pulse" vectorEffect="non-scaling-stroke" d={d} pathLength={100}/>}
      </g>;
    })}
  </svg>;
}

function selectedClients(scope:Scope, options:Options):Recipient[] {
  if(scope.all_clients) return [{name:'All eligible clients',id:'all',group:true}];
  return [
    ...(scope.client_ids??[]).map(id=>({id,group:false,name:options.clients.find(c=>c.id===id)?.name || 'Client'})),
    ...(scope.client_group_ids??[]).map(id=>({id,group:true,name:options.groups.find(g=>g.id===id)?.name || 'Group'})),
  ];
}

const dates=[
  {label:'3 days before',icon:CalendarClock},
  {label:'Due today',icon:CalendarCheck},
  {label:'7 days overdue',icon:Clock},
] as const;

export function CollectionMap({rule,scope,options,busy,folders,reminder,clients,review}:MapProps) {
  const folderIDs=scope.folder_ids??[];
  const folder=scope.all_folders?'All folders':folderIDs.length===1 ?
    options.folders.find(f=>f.id===folderIDs[0])?.name??'1 folder':folderIDs.length?folderIDs.length+' folders':'Invoice folders';
  const selected=selectedClients(scope,options);
  const shown=selected.slice(0,3);
  const columns=selected.length?shown.length+1:3;
  return <div role="group" aria-label="Invoice workflow" className="flow-path collection-map" inert={busy}>
    <button type="button" className="map-source" aria-haspopup="dialog" onClick={folders}>
      <Icon as={FolderOpen} size={26}/>
      <span>{folder!=='Invoice folders' && <span className="visually-hidden">Invoice folders, </span>}{folder}</span>
    </button>
    <Wires stage={1} count={dates.length}/>
    <div role="group" aria-label="Reminder dates" className="map-timing">
      {dates.map(({label,icon},i)=><button key={label} type="button" aria-haspopup="dialog" title={rule.steps[i]!.name} onClick={()=>reminder(i)}>
        <Icon as={icon} size={20}/>
        <strong>{label}</strong>
        <small>{rule.steps[i]!.schedule.local_time}</small>
        <span className="visually-hidden">{rule.steps[i]!.name}</span>
        {i===0 && <span className="visually-hidden">Find invoices due in three days, {rule.timezone}</span>}
      </button>)}
    </div>
    <Wires stage={2} count={dates.length}/>
    <Wires stage={3} count={columns} tracked={shown.length || columns}/>
    <div className="map-clients" role="group" aria-label="Clients and groups">
      {shown.length ? <>
        {shown.map(person=><button key={(person.group?'g':'c')+person.id} type="button" aria-haspopup="dialog" title={person.name}
          onClick={()=>person.id==='all'?clients('people'):clients(person.group?'groups':'people',person)}>
          <span className="map-avatar" aria-hidden="true">{person.group?<Icon as={Users} size={18}/>:Array.from(person.name.trim())[0]?.toUpperCase()}</span>
          <span className="map-client-name">{person.name}</span>
        </button>)}
        <button type="button" aria-haspopup="dialog" onClick={()=>clients('people')} aria-label="Choose clients">
          <Icon as={Plus} size={22}/><span>{selected.length>shown.length?'+'+(selected.length-shown.length)+' more':'Edit'}</span>
        </button>
      </>:<>
        <button type="button" aria-haspopup="dialog" onClick={()=>clients('people')} aria-label="Choose clients"><Icon as={UserPlus} size={20}/>Clients</button>
        <button type="button" aria-haspopup="dialog" onClick={()=>clients('groups')}><Icon as={Users} size={20}/>Groups</button>
        <button type="button" aria-haspopup="dialog" onClick={()=>clients('all')}><Icon as={ListChecks} size={20}/>All clients</button>
      </>}
    </div>
    <Wires stage={4} count={columns} tracked={shown.length || columns}/>
    <button className="button primary map-continue" type="button" aria-controls="group-preview" onClick={review}>Continue</button>
  </div>;
}
