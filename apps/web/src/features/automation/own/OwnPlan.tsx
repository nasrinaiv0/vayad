import {useCallback, useRef, useState} from 'react';
import {X} from 'lucide-react';
import {ErrorState, Icon} from '../../../components/ui/primitives';
import type {Route} from '../../../lib/router';
import {useWorkspaceData} from '../../../lib/workspace';
import {usePlans} from '../../send/usePlans';
import type {Membership} from '../collection';
import {CollectionMap, useCollectionMap, type MapActions} from '../CollectionMap';
import {MapControls, type PlanView} from '../MapControls';
import {folderLabel, peopleLabel} from '../MapPeople';
import {PlanList} from '../PlanList';
import {keepPlan, recallPlan} from '../planMemory';
import {insertStep} from '../planModel';
import type {Working} from '../planState';
import {PlanTitle} from '../PlanTitle';
import {UndoNote} from '../UndoNote';
import type {Timeline} from '../useHistory';
import {usePlanChanges} from '../usePlanChanges';
import {useWorkspaceOptions} from '../useWorkspaceOptions';
import {firstDraft, flowOf} from './ownFlows';
import {OwnSheets, type OwnSheet} from './OwnSheets';
import {caseLabel, OwnTest, useOwnTest} from './OwnTest';
import {planState} from './ownState';
import './ownPlan.css';

const NONE: ReadonlySet<number> = new Set(), NO_WORDS: ReadonlyMap<number, readonly string[]> = new Map();
const nothing = () => undefined;

/** The reminders a person plans for their own clients and sends themselves, from the map to the invoices they run for. */
export function OwnPlan({owner, businesses, switchBusiness, onOpen}: {owner: string; businesses: Membership[]; switchBusiness: (id: string) => void; onOpen: (route: Route) => void}) {
  const {capabilities} = useWorkspaceData();
  const canStart = capabilities?.complete_drafts_configured === true;
  const {plans} = usePlans(canStart ? owner : null), state = planState(plans);
  const [initial] = useState(firstDraft);
  const [sheet, setSheet] = useState<OwnSheet>();
  const [view, setView] = useState<PlanView>('map');
  const canvas = useRef<HTMLDivElement>(null);
  const keep = useCallback((next: Timeline<Working>) => keepPlan(owner, next), [owner]);
  const changes = usePlanChanges({initial, canvas, busy: false, onChange: nothing, recalled: () => recallPlan(owner), keep});
  const {working} = changes, {plan, scope} = working;
  const [start] = useState(scope);
  const {source, failure, retry} = useWorkspaceOptions(undefined, owner, false, null, start), {options, whose} = source;
  const test = useOwnTest(plan);
  const map = useCollectionMap({plan, scope, options, whose, matchedClient: undefined, editable: true});
  const on: MapActions = {
    folders: () => setSheet({kind: 'scope', view: {kind: 'folders'}}),
    clients: (intent, recipient) => setSheet({kind: 'scope', view: {kind: 'clients', intent, recipient}}),
    step: index => setSheet({kind: 'step', key: plan.keys[index]!}),
    add: place => { if (typeof place === 'number') changes.apply(insertStep(plan, place, 'reminder'), 'Added a reminder.'); },
    check: () => setSheet({kind: 'info', page: 'check'}),
    outcome: page => setSheet({kind: 'info', page}),
  };
  const chosen = scope.all_clients || !!scope.client_ids?.length;

  return <div className="collection-layout">
    <div className="flow-canvas" ref={canvas} tabIndex={-1}>
      <PlanTitle rule={plan.rule} named badge={state.badge} tone={state.tone} businesses={businesses} member={undefined} busy={false} onBusiness={switchBusiness}/>
      {failure && <ErrorState message={failure} onRetry={retry}/>}
      {view === 'map' ? <CollectionMap map={map} scope={scope} options={options} whose={whose} busy={false} editable matchedClient={undefined} held={false}
          results={test.results} problems={NONE} on={on}/>
        : <PlanList shape={map.shape} own folders={folderLabel(scope, options, whose)} people={peopleLabel(scope, options, whose)} editable busy={false} problems={NO_WORDS} on={on} onCommand={changes.command}/>}
      <MapControls flow={flowOf(plan)?.label ?? 'Your own flow'} onFlows={() => setSheet({kind: 'flows'})} view={view} setView={setView} history={changes} zoom={map.view} busy={false}/>
      {test.now !== 'unpaid' && <button type="button" className="match-trace" onClick={() => test.setCase('unpaid')}>
        <span className="visually-hidden">End the test of </span>{caseLabel(test.now)} <Icon as={X} size={15}/></button>}
      <div className="own-start">
        <button type="button" className="button primary block" disabled={!canStart} onClick={() => setSheet(chosen ? {kind: 'start'} : {kind: 'scope', view: {kind: 'clients', intent: 'people'}, then: 'start'})}>Start reminders</button>
        <p>{capabilities && !canStart ? 'Reminders can’t start right now. Try again later.' : 'You see every invoice before anything starts.'}</p>
      </div>
      <UndoNote note={changes.note} onUndo={changes.undo} close={changes.closeNote}/>
    </div>
    <aside className="flow-preview" aria-label="Test this plan">
      <OwnTest test={test} plan={plan}/>
    </aside>
    {sheet && <OwnSheets owner={owner} sheet={sheet} working={working} source={source} emailNote="" show={setSheet} save={changes.change} apply={changes.apply}
      command={changes.command} test={path => test.setCase(path === 'paid' ? 'paid' : 'reply')} onOpen={onOpen}/>}
  </div>;
}
