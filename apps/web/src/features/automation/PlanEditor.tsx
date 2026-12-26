import {useCallback, useMemo, useRef, useState} from 'react';
import {Settings2, ShieldCheck, X} from 'lucide-react';
import {Dialog} from '../../components/ui/Dialog';
import {ErrorState, Icon} from '../../components/ui/primitives';
import {useDraft} from '../../lib/draft';
import {useWorkspaceData} from '../../lib/workspace';
import {MailPrompt} from '../mail/MailPrompt';
import {emptyScope, matchLabel, type Membership, type Rule, type Workflow} from './collection';
import {exampleFor} from './example';
import {MapControls, type PlanView} from './MapControls';
import {folderLabel, peopleLabel} from './MapPeople';
import {InvoiceForecast, Matches} from './Matches';
import {ActivityCard, FlowRow} from './PlanAside';
import {PlanList} from './PlanList';
import {forgetPlan, keepPlan, recallPlan} from './planMemory';
import {CollectionMap, useCollectionMap, type MapActions} from './CollectionMap';
import {PlanSheets, type Sheet} from './PlanSheets';
import {sameDraft, type Draft, type Working} from './planState';
import {PlanTitle} from './PlanTitle';
import {startersFor, starterOf} from './starters';
import {UndoNote} from './UndoNote';
import type {Timeline} from './useHistory';
import {usePlanChanges} from './usePlanChanges';
import {useTrace} from './useTrace';
import {useWorkspaceOptions} from './useWorkspaceOptions';
import {PreviewPanels, useWorkflowPreview} from './WorkflowPreview';
import {SavedWorkflows} from './WorkspaceControls';

interface EditorProps { template: Rule; member: Membership | undefined; sandbox: boolean; businesses: Membership[]; switchBusiness: (id: string) => void }

/** Say which step has something to change, and keep what concerns the whole plan apart. */
function problemsOf(problems: ReadonlyArray<{step_index: number | null; message: string}>, refused: string, count: number) {
  const steps = new Map<number, string[]>(), plan: string[] = [];
  // Dates that can't be worked out come back as one sentence that starts with the step it is about.
  const at = Number(/^Step (\d+) /.exec(refused)?.[1]) - 1;
  if (at >= 0 && at < count) steps.set(at, [refused]);
  for (const {step_index, message} of problems) {
    if (step_index === null) plan.push(message);
    else steps.set(step_index, [...(steps.get(step_index) ?? []), message]);
  }
  return {steps, plan};
}

export function PlanEditor({template, member, sandbox, businesses, switchBusiness}: EditorProps) {
  const [initial] = useState<Draft>({rule: template, scope: emptyScope, connection_id: null});
  const [saved, setSaved] = useState<Workflow | null>(null);
  const [saving, setSaving] = useState(false);
  const [sheet, setSheet] = useState<Sheet>();
  const [view, setView] = useState<PlanView>('map');
  const [switchTo, requestSwitch] = useState<string>();
  const canvas = useRef<HTMLDivElement>(null);
  const trace = useTrace(canvas), {match} = trace;
  // A business keeps its plans on the server. Anyone else's preview waits here while they look at another page.
  const {owner} = useWorkspaceData(), own = !member;
  const keep = useCallback((next: Timeline<Working>) => { if (own) keepPlan(owner, next); }, [own, owner]);
  const changes = usePlanChanges({initial, canvas, busy: saving, onChange: trace.expire, recalled: () => own ? recallPlan(owner) : undefined, keep});
  const {working, draft} = changes, {plan, scope} = working, {rule} = plan;
  const dirty = useMemo(() => !sameDraft(draft, saved ?? initial), [draft, saved, initial]);
  const [start] = useState(scope);
  const workspace = useWorkspaceOptions(member, owner, sandbox, saved, start), {options, whose} = workspace.source;
  const preview = useWorkflowPreview(rule);
  const starters = useMemo(() => startersFor(template), [template]);
  const example = exampleFor(useDraft().draft, preview.due, preview.test.facts.outstanding_minor);
  const editable = !member || member.manage;
  const problems = useMemo(() => problemsOf(preview.forecast?.check?.problems ?? [], preview.error, rule.steps.length), [preview.forecast, preview.error, rule.steps.length]);
  const map = useCollectionMap({plan, scope, options, whose, matchedClient: match?.client_id, editable});
  const load = (record: Workflow | null) => { setSaved(record); changes.reset(record ?? initial); };
  const close = () => setSheet(undefined);
  const on: MapActions = {
    folders: () => setSheet({kind: 'scope', view: {kind: 'folders'}}),
    clients: (intent, recipient) => setSheet({kind: 'scope', view: {kind: 'clients', intent, recipient}}),
    step: index => setSheet({kind: 'step', key: plan.keys[index]!}),
    add: place => setSheet(typeof place === 'number' ? {kind: 'add', place} : {kind: 'end', place}),
    check: () => setSheet({kind: 'check'}),
    outcome: path => setSheet({kind: 'outcome', path}),
  };
  const status = preview.loading ? 'Checking schedule…' : preview.error ? 'Check the schedule below' : preview.test.label + ' preview';

  return <div className="collection-layout">
    <div className="flow-canvas" ref={canvas} tabIndex={-1}>
      <PlanTitle rule={rule} named={!!saved || rule.name !== template.name} badge={!editable ? 'Read only' : member && sandbox ? 'Sandbox' : 'Preview only'}
        businesses={businesses} member={member} busy={saving} onBusiness={id => dirty ? requestSwitch(id) : switchBusiness(id)}/>
      {workspace.failure && <ErrorState message={workspace.failure} onRetry={workspace.retry}/>}
      {view === 'map' ? <CollectionMap map={map} scope={scope} options={options} whose={whose} busy={saving} editable={editable} matchedClient={match?.client_id}
          held={!!match?.forecast.discovery_hold} results={match?.forecast.simulation ?? preview.forecast?.simulation} problems={new Set(problems.steps.keys())} on={on}/>
        : <PlanList shape={map.shape} own={whose === 'own'} folders={folderLabel(scope, options, whose)} people={peopleLabel(scope, options, whose)} editable={editable} busy={saving} problems={problems.steps} on={on} onCommand={changes.command}/>}
      {problems.plan.map(problem => <p key={problem} className="map-problem" role="status">{problem}</p>)}
      {/* Before the tools, so it stops above them. */}
      <UndoNote note={changes.note} onUndo={changes.undo} close={changes.closeNote}/>
      <MapControls flow={starterOf(rule, starters)?.label ?? 'Your own flow'} onFlows={editable ? () => setSheet({kind: 'starters'}) : undefined} view={view} setView={setView}
        history={editable ? changes : undefined} zoom={map.view} busy={saving}/>
      {match ? <button type="button" className="match-trace" onClick={trace.clear}>
        <span className="visually-hidden">Exit preview for </span>
        <bdi>{match.invoice_number}</bdi> · {matchLabel(match)} <Icon as={X} size={15}/>
      </button> : <p className="map-note" aria-live="polite"><Icon as={ShieldCheck} size={16}/>
        <span>{member && dirty && 'Unsaved edits · '}{status} · No live messages are sent.</span></p>}
    </div>
    <aside id="group-preview" tabIndex={-1} className="flow-preview" aria-label="Test this plan">
      {match && <section className="card panel-card">
        <InvoiceForecast row={match} zone={rule.timezone}/>
        <button type="button" className="button secondary" onClick={trace.clear}>Return to test dates</button>
      </section>}
      <ActivityCard busy={saving} onOpen={page => setSheet({kind: 'record', page})}/>
      {member?.manage && <MailPrompt member={member}/>}
      {member?.manage && sandbox && <SavedWorkflows optionsReady={workspace.ready} options={workspace.options} forecastReady={!!preview.forecast}
        onBusy={setSaving} expire={trace.expire} member={member} draft={draft} dirty={dirty} load={load}/>}
      {member?.manage && <Matches member={member} scope={scope} rule={rule} epoch={trace.epoch} key={[saved?.id, saved?.revision, rule.timezone].join('/')}
        trace={trace.show} clear={trace.clear}/>}
      {!match && <PreviewPanels preview={preview} example={example}/>}
      <section className="card plan-details" inert={saving}><FlowRow icon={Settings2} title="Details" hint={<><bdi>{rule.name}</bdi> · {rule.timezone}</>} onOpen={() => setSheet({kind: 'details'})}/></section>
      <p className="fine-print plan-truth">Preview only. This plan doesn’t send reminders yet.{!(member?.manage && sandbox) && ' This preview resets when you close Vayad.'}</p>
    </aside>
    {switchTo !== undefined && <Dialog open title="Switch workspace?" size="sm" onClose={() => requestSwitch(undefined)}>
      <p>Switching will discard your unsaved changes to <bdi>{rule.name}</bdi>.</p>
      <div className="button-row stretch">
        <button type="button" className="button secondary" onClick={() => requestSwitch(undefined)}>Keep editing</button>
        <button type="button" className="button primary" disabled={saving} onClick={() => { forgetPlan(); switchBusiness(switchTo); }}>Discard and switch</button>
      </div>
    </Dialog>}
    {sheet && <PlanSheets sheet={sheet} working={working} starters={starters} editable={editable} member={member} source={workspace.source} preview={preview}
      traced={!!match} problems={problems.steps} example={example}
      save={next => { close(); changes.change(next); }} apply={(change, text) => { close(); changes.apply(change, text); }}
      command={(value, index, from) => { close(); changes.command(value, index, from); }} close={close}
      test={scenario => { trace.clear(); preview.selectScenario(scenario); close(); }}/>}
  </div>;
}
