import type {Route} from '../../../lib/router';
import type {Change} from '../planModel';
import type {Working} from '../planState';
import type {ChoiceSource} from '../ScopePicker';
import {ScopeSheet, type ScopeView} from '../ScopeSheet';
import type {StepCommand} from '../StepMenu';
import {StarterSheet} from '../StarterSheet';
import {ChangeSheet} from './ChangeSheet';
import {flowOf, OWN_FLOWS, withFlow} from './ownFlows';
import {OwnInfo, type InfoPage} from './OwnInfo';
import type {Offer} from './ownPlan';
import {OwnStep} from './OwnStep';
import {StartSheet} from './StartSheet';

/** `then` says that the person wanted to start and still has to choose their clients. */
export type OwnSheet = {kind: 'scope'; view: ScopeView; then?: 'start'} | {kind: 'step'; key: number} | {kind: 'info'; page: InfoPage} | {kind: 'flows'} | {kind: 'start'}
  | {kind: 'change'; updates: readonly Offer[]};

export function OwnSheets({owner, sheet, working, source, emailNote, show, save, apply, command, test, onOpen}: {
  owner: string; sheet: OwnSheet; working: Working; source: ChoiceSource; emailNote: string; show: (sheet?: OwnSheet) => void;
  save: (next: Working) => void; apply: (change: Change, text?: string) => void; command: (command: StepCommand, index: number) => void;
  test: (path: 'paid' | 'review') => void; onOpen: (route: Route) => void;
}) {
  const {plan, scope} = working, close = () => show();
  switch (sheet.kind) {
    case 'scope': return <ScopeSheet view={sheet.view} scope={scope} source={source} editable close={close} {...(sheet.then ? {action: 'Continue'} : {})}
      save={next => { save({...working, scope: next}); show(sheet.then && (next.all_clients || next.client_ids?.length) ? {kind: 'start'} : undefined); }}/>;
    case 'step': {
      const index = plan.keys.indexOf(sheet.key);
      return index < 0 ? null : <OwnStep plan={plan} index={index} emailNote={emailNote} close={close}
        save={change => { close(); apply(change); }} command={(value, place) => { close(); command(value, place); }}/>;
    }
    case 'info': return <OwnInfo page={sheet.page} close={close} test={path => { close(); test(path); }}/>;
    case 'flows': return <StarterSheet starters={OWN_FLOWS} current={flowOf(plan)?.id} close={close}
      choose={flow => { close(); apply({plan: withFlow(plan, flow)}, `Changed to ${flow.label}.`); }}/>;
    case 'start': return <StartSheet owner={owner} plan={plan} wanted={scope} onClose={close} onOpen={onOpen}/>;
    case 'change': return <ChangeSheet owner={owner} changes={sheet.updates} onClose={close} onOpen={onOpen}/>;
  }
}
