import {useMemo, type CSSProperties} from 'react';
import {BellRing, CircleCheck, FolderOpen, GitBranch, HandHeart, MessageCircle} from 'lucide-react';
import {Icon} from '../../components/ui/primitives';
import type {components} from '../../schema';
import type {Options, Scope} from './collection';
import {folderLabel, MapPeople, peopleOn, type ClientIntent, type Recipient} from './MapPeople';
import {Branches, DueCard, MapPlus, SHORT_ACTION, StepCard} from './MapParts';
import {mapColumns} from './mapLayout';
import {mapLinks, planShape, type MapStep, type PlanShape} from './mapShape';
import {MapLines} from './MapLines';
import type {Whose} from './ScopePicker';
import type {Plan} from './planModel';
import {whenLabel} from './ruleModel';
import {useMapView} from './useMapView';
import type {Outcome} from './WorkflowPreview';
import './collectionMap.css';

/** Where a new step can go: before the step with this number, or at the end of one of the two answers. */
export type AddPlace = number | 'paid' | 'answered';
export interface MapActions {
  folders: () => void; step: (index: number) => void; clients: (intent: ClientIntent, recipient?: Recipient) => void;
  check: () => void; outcome: (path: Exclude<Outcome, 'outstanding'>) => void; add: (place: AddPlace) => void;
}
type Results = components['schemas']['SimulatedStep'][] | undefined;
interface MapProps {
  plan: Plan; scope: Scope; options: Options; whose: Whose; busy: boolean; editable: boolean; matchedClient: string | undefined; held: boolean;
  results: Results; problems: ReadonlySet<number>; on: MapActions;
}

export function useCollectionMap({plan, scope, options, whose, matchedClient, editable}: Pick<MapProps, 'plan' | 'scope' | 'options' | 'whose' | 'matchedClient' | 'editable'>) {
  const shape = useMemo(() => planShape(plan.rule, plan.keys), [plan]);
  const people = useMemo(() => peopleOn(scope, options, whose, matchedClient), [scope, options, whose, matchedClient]);
  const {links, stubs} = useMemo(() => mapLinks(shape, people.columns, editable, editable && whose !== 'own'), [shape, people.columns, editable, whose]);
  const signature = [shape.dates, [shape.due], shape.after].map(row => row.map(({key, branches}) => key + ':' + branches.length).join()).join('/')
    + (shape.answer ? 'a' : '') + (shape.thanks ? 't' : '');
  const view = useMapView({links, stubs, shape: signature});
  const rows = {dates: shape.dates.map(widthOf), after: [shape.due, ...shape.after].map(widthOf)};
  return {shape, people, view, columns: mapColumns({...rows, people: people.columns}), steps: mapColumns({...rows, people: 0})};
}
const widthOf = (item: MapStep) => item.branches.length;
const columnsOf = (items: readonly MapStep[]) => items.map(item => `minmax(0, ${Math.max(1, widthOf(item))}fr)`).join(' ');

/** What became of the day 30 step in this test, when that isn't simply "Day 30". */
function lastHint(last: NonNullable<Results>[number] | undefined): string | undefined {
  if (last?.blocked_by_safety === 'missed run') return 'Missed';
  if (last?.blocked_by_safety === 'send limit reached') return 'Limit met';
  if (last?.branch === 'stopped') return 'Stopped';
  return last?.action === 'stop' ? `Stop on day 30` : undefined;
}

export function CollectionMap({map, scope, options, whose, busy, editable, matchedClient, held, results, problems, on}: Omit<MapProps, 'plan'> & {map: ReturnType<typeof useCollectionMap>}) {
  const {shape, people, view, columns, steps} = map;
  const {dates, due, after} = shape;
  const path = held ? 'review' : results?.[0]?.path, own = whose === 'own';
  const card = (item: MapStep) => ({item, own, answer: shape.answer, problem: problems.has(item.index), onOpen: on.step});
  const folder = folderLabel(scope, options, whose);
  const style = {'--map-scale': view.zoom, '--columns': columns, '--steps': steps, ...(view.zoom === 1 ? {} : {'--view': view.viewWidth + 'px', transform: `scale(${view.zoom})`})} as CSSProperties;
  return <div className="map-view" ref={view.setView} data-large={view.large || undefined}><div className="map-space" style={view.size}>
    <div role="group" data-path={path} data-dense={columns > 4 || undefined} aria-label="Reminder plan" className="flow-path collection-map" inert={busy} ref={view.setMap} style={style}>
      <MapLines wires={view.wires} shape={shape} people={people} path={path} results={results} matched={matchedClient}/>
      <button type="button" className="map-source" data-box="source" data-flip="" aria-haspopup="dialog" onClick={on.folders}>
        <Icon as={FolderOpen} size={26}/>
        <span>{folder && whose !== 'own' && <span className="visually-hidden">Invoice folders, </span>}{folder || 'Invoice folders'}</span>
      </button>
      <div role="group" aria-label="Reminder dates" className="map-timing" style={{gridTemplateColumns: columnsOf(dates)}}>
        {dates.map((item, i) => <div key={item.key} className="map-column" data-flip="">
          {editable && <MapPlus box={i ? undefined : 'plus-start'} onAdd={() => on.add(item.index)}
            label={i ? `Add a step between ${say(dates[i - 1]!)} and ${say(item)}` : `Add a step before ${say(item)}`}/>}
          <StepCard {...card(item)}/>
          <Branches item={item} onOpen={on.step}/>
          {editable && i === dates.length - 1 && <MapPlus box="plus-dates" label={`Add a step after ${say(item)}`} onAdd={() => on.add(due.index)}/>}
        </div>)}
        {editable && !dates.length && <div className="map-first"><MapPlus label={`Add a step before ${say(due)}`} onAdd={() => on.add(due.index)}/></div>}
      </div>
      <MapPeople people={people} scope={scope} whose={whose} matched={matchedClient} onClients={on.clients}/>
      <button className="map-decision" type="button" data-box="check" data-flip="" aria-haspopup="dialog" onClick={on.check}>
        <Icon as={GitBranch} size={19}/>Check payment &amp; replies
      </button>
      <div role="group" aria-label="Collection outcomes" className="map-outcomes" style={{gridTemplateColumns: `1fr 1fr ${columnsOf([widest([due, ...after])])}`}}>
        <OutcomeColumn path="paid" shape={shape} active={path === 'paid'} editable={editable && !own} on={on}/>
        <OutcomeColumn path="review" shape={shape} active={path === 'review'} editable={editable && !own} on={on}/>
        <div className="map-column" data-flip="">
          <DueCard {...card(due)} active={path === 'outstanding'} hint={path === 'outstanding' ? lastHint(results?.find(r => r.step_index === due.index)) : undefined}/>
          <div className="map-chain"><Branches item={due} onOpen={on.step}/>
          {after.map((item, i) => <div key={item.key} className="map-next" data-flip="">
            {editable ? <MapPlus label={`Add a step between ${say(i ? after[i - 1]! : due)} and ${say(item)}`} onAdd={() => on.add(item.index)}/> : <span className="map-gap"/>}
            <StepCard {...card(item)}/>
            <Branches item={item} onOpen={on.step}/>
          </div>)}
          {editable && <MapPlus box="plus-end" label={`Add a step after ${say(after.at(-1) ?? due)}`} onAdd={() => on.add(due.index + after.length + 1)}/>}</div>
        </div>
      </div>
    </div>
  </div></div>;
}

const say = (item: MapStep) => whenLabel(item.step.schedule);
const widest = (items: readonly MapStep[]) => items.reduce((a, b) => widthOf(b) > widthOf(a) ? b : a);

const OUTCOMES = {
  paid: {label: 'Paid in full', hint: 'Stop', icon: CircleCheck, box: 'paid', place: 'paid', add: 'Add a step after Paid in full'},
  review: {label: 'Needs review', hint: 'Hold', icon: MessageCircle, box: 'answered', place: 'answered', add: 'Add a step after Needs review'},
} as const;

function OutcomeColumn({path, shape, active, editable, on}: {path: 'paid' | 'review'; shape: PlanShape; active: boolean; editable: boolean; on: MapActions}) {
  const {label, hint, icon, box, place, add} = OUTCOMES[path];
  const next = path === 'paid' ? shape.thanks ? 'Thank them' : undefined : shape.answer && SHORT_ACTION[shape.answer];
  return <div className="map-column" data-flip="">
    <button type="button" className="map-outcome" data-box={box} data-outcome={path} aria-haspopup="dialog" aria-current={active ? 'step' : undefined} onClick={() => on.outcome(path)}>
      <span className="outcome-icon"><Icon as={icon} size={19}/></span><strong>{label}</strong><small>{hint}</small>
    </button>
    <div className="map-chain">{next ? <><span className="map-gap"/><button type="button" className="map-step map-after" data-box={'after-' + box} data-tone="on" aria-haspopup="dialog" onClick={() => editable ? on.add(place) : on.outcome(path)}>
      <Icon as={path === 'paid' ? HandHeart : BellRing} size={19}/><strong>{next}</strong><span className="visually-hidden"> after {label}</span></button></>
      : editable && <MapPlus box={'after-' + box} label={add} onAdd={() => on.add(place)}/>}</div>
  </div>;
}
