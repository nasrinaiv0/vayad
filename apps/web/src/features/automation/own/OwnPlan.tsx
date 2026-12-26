import {useCallback, useMemo, useRef, useState} from 'react';
import {X} from 'lucide-react';
import {ErrorState, Icon} from '../../../components/ui/primitives';
import {useDeviceRecords} from '../../../lib/deviceRecords';
import type {Draft} from '../../../lib/draft';
import {localToday} from '../../../lib/format';
import {useMediaQuery} from '../../../lib/media';
import {prefersReducedMotion} from '../../../lib/motion';
import type {Route} from '../../../lib/router';
import {useWorkspaceData} from '../../../lib/workspace';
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
import {startOf, type Timeline} from '../useHistory';
import {usePlanChanges} from '../usePlanChanges';
import {useWorkspaceOptions} from '../useWorkspaceOptions';
import {firstDraft, flowOf} from './ownFlows';
import {changesFor, remindersOf} from './ownPlan';
import {OwnSheets, type OwnSheet} from './OwnSheets';
import {caseLabel, OwnTest, useOwnTest} from './OwnTest';
import {planState} from './ownState';
import {RunningCard} from './RunningCard';
import {savedPlan, savePlan} from './savedMap';
import {useInvoiceLink} from './useInvoiceLink';
import {useRunning} from './useRunning';
import './ownPlan.css';

const NONE: ReadonlySet<number> = new Set(), NO_WORDS: ReadonlyMap<number, readonly string[]> = new Map();
const nothing = () => undefined;
/** Email from a connected mailbox is a service of its own, with its own switch on this page. */
const EMAIL_NOTE = 'You send this email yourself. “Follow up automatically” on this page can send email for you.';
function savedTimeline(owner: string): Timeline<Working> | undefined {
  const working = savedPlan(owner);
  return working && startOf(working);
}

/** The reminders a person plans for their own clients and sends themselves, from the map to the invoices they run for. */
export function OwnPlan({owner, businesses, switchBusiness, onOpen, onOpenInvoice}: {
  owner: string; businesses: Membership[]; switchBusiness: (id: string) => void; onOpen: (route: Route) => void; onOpenInvoice: ((invoice: Draft) => void) | undefined;
}) {
  const {capabilities} = useWorkspaceData();
  const canStart = capabilities?.complete_drafts_configured === true;
  const running = useRunning(canStart ? owner : null), {plans} = running, state = planState(plans);
  const link = useInvoiceLink(owner, onOpenInvoice, onOpen);
  const [initial] = useState(firstDraft);
  const [sheet, setSheet] = useState<OwnSheet>();
  const [view, setView] = useState<PlanView>('map');
  const wide = useMediaQuery('(min-width: 1024px)');
  const canvas = useRef<HTMLDivElement>(null), aside = useRef<HTMLElement>(null);
  const {assertCurrent} = useDeviceRecords();
  const [saved, setSaved] = useState(true);
  const keep = useCallback((next: Timeline<Working>) => {
    try { assertCurrent(); } catch { return; } // Signed out in another tab. Nothing of this account is written any more.
    keepPlan(owner, next);
    setSaved(savePlan(owner, next.now));
  }, [owner, assertCurrent]);
  const changes = usePlanChanges({initial, canvas, busy: false, onChange: nothing, recalled: () => recallPlan(owner) ?? savedTimeline(owner), keep});
  const {plan, scope: planned} = changes.working;
  const [start] = useState(planned);
  const {ready, source, failure, retry} = useWorkspaceOptions(undefined, owner, false, null, start), {options, whose} = source;
  // A saved map can still name a client who was deleted since. Nobody has to clear them away by hand.
  const scope = useMemo(() => ready ? {...planned, client_ids: planned.client_ids?.filter(id => options.clients.some(client => client.id === id)) ?? []} : planned,
    [ready, planned, options.clients]);
  const working = {...changes.working, scope};
  const test = useOwnTest(plan);
  const updates = useMemo(() => plans.status === 'ready' ? changesFor(remindersOf(plan), plans.plans, localToday()) : [], [plan, plans]);
  const map = useCollectionMap({plan, scope, options, whose, matchedClient: undefined, editable: true});
  const on: MapActions = {
    folders: () => setSheet({kind: 'scope', view: {kind: 'folders'}}),
    clients: (intent, recipient) => setSheet({kind: 'scope', view: {kind: 'clients', intent, recipient}}),
    step: index => setSheet({kind: 'step', key: plan.keys[index]!}),
    add: place => { if (typeof place === 'number') changes.apply(insertStep(plan, place, 'reminder'), 'Added a reminder.'); },
    check: () => setSheet({kind: 'info', page: 'check'}),
    outcome: page => setSheet({kind: 'info', page}),
  };
  const showRunning = () => {
    const [first] = aside.current?.querySelectorAll<HTMLElement>('.running-open') ?? [];
    first?.focus({preventScroll: true});
    first?.scrollIntoView({block: 'center', behavior: prefersReducedMotion() ? 'auto' : 'smooth'});
  };
  const chosen = scope.all_clients || !!scope.client_ids?.length;
  const cannot = capabilities && !canStart ? 'Reminders can’t start right now. Try again later.' : '';
  // Beside the title where the page has two columns, so nobody has to scroll past the map to find it.
  const startButton = <button type="button" className="button primary own-button" disabled={!canStart}
    onClick={() => setSheet(chosen ? {kind: 'start'} : {kind: 'scope', view: {kind: 'clients', intent: 'people'}, then: 'start'})}>Start reminders</button>;

  return <div className="collection-layout">
    <div className="flow-canvas" ref={canvas} tabIndex={-1}>
      <div className="own-head"><PlanTitle rule={plan.rule} named badge={state.badge} tone={state.tone} onBadge={state.tone === 'neutral' ? undefined : showRunning} businesses={businesses} member={undefined} busy={false} onBusiness={switchBusiness}/>{wide && startButton}</div>
      {failure && <ErrorState message={failure} onRetry={retry}/>}
      {view === 'map' ? <CollectionMap map={map} scope={scope} options={options} whose={whose} busy={false} editable matchedClient={undefined} held={false}
          results={test.results} problems={NONE} on={on}/>
        : <PlanList shape={map.shape} own folders={folderLabel(scope, options, whose)} people={peopleLabel(scope, options, whose)} editable busy={false} problems={NO_WORDS} on={on} onCommand={changes.command}/>}
      <MapControls flow={flowOf(plan)?.label ?? 'Your own flow'} onFlows={() => setSheet({kind: 'flows'})} view={view} setView={setView} history={changes} zoom={map.view} busy={false}/>
      {test.now !== 'unpaid' && <button type="button" className="match-trace" onClick={() => test.setCase('unpaid')}>
        <span className="visually-hidden">End the test of </span>{caseLabel(test.now)} <Icon as={X} size={15}/></button>}
      {(!wide || cannot) && <div className="own-start">{!wide && startButton}<p>{cannot || 'You see every invoice before anything starts.'}</p></div>}
      <UndoNote note={changes.note} onUndo={changes.undo} close={changes.closeNote}/>
    </div>
    <aside ref={aside} className="flow-preview" aria-label="Running reminders and test">
      <RunningCard running={running} opening={link.opening} canChange={updates.some(({status}) => status === 'ready')} onInvoice={plan => void link.open(plan)}
        onClient={id => onOpen({view: 'client', id})} onUse={() => setSheet({kind: 'change', updates})}/>
      <OwnTest test={test} plan={plan}/>
      <p className="fine-print plan-truth">{saved ? 'Your plan is saved on this device.' : 'This device can’t keep your plan. It resets when you close Vayad.'}</p>
    </aside>
    {sheet && <OwnSheets owner={owner} sheet={sheet} working={working} source={source} emailNote={capabilities?.follow_ups_configured ? EMAIL_NOTE : ''} show={setSheet} save={changes.change} apply={changes.apply}
      command={changes.command} test={path => test.setCase(path === 'paid' ? 'paid' : 'reply')} onOpen={onOpen}/>}
  </div>;
}
