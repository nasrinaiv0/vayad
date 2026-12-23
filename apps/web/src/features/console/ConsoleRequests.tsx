import {useState} from 'react';
import {Dialog} from '../../components/ui/Dialog';
import {Badge, EmptyState, Segmented} from '../../components/ui/primitives';
import {formatDate} from '../../lib/format';
import {REQUEST_KINDS, REQUEST_STATUS, type PrivacyRequest, type Step} from './consoleData';
import type {Save} from './useConsole';

const personOf = (request: PrivacyRequest) => request.email ?? 'Deleted account';

export function ConsoleRequests({requests, busy, save}: {requests: PrivacyRequest[]; busy: boolean; save: Save}) {
  const [chosen, setChosen] = useState<PrivacyRequest | null>(null);
  if (!requests.length) return <EmptyState title="No privacy requests">When someone asks for their data, a correction or deletion, it appears here.</EmptyState>;
  return <section aria-label="Privacy requests">
    <ul className="card grouped">{requests.map(request => {
      const contents = <><span className="grouped-label">{REQUEST_KINDS[request.kind]}
        <small className="console-email">{personOf(request)}, received {formatDate(request.received)}</small></span>
        <Badge tone={request.status === 'received' ? 'warning' : 'neutral'}>{REQUEST_STATUS[request.status]}</Badge></>;
      return <li key={request.id} className="grouped-row-wrap">{request.open
        ? <button type="button" className="grouped-row" onClick={() => setChosen(request)}>{contents}</button>
        : <div className="grouped-row">{contents}</div>}</li>;
    })}</ul>
    <Dialog open={chosen !== null} onClose={() => setChosen(null)} busy={busy} size="sm" title={chosen ? REQUEST_KINDS[chosen.kind] : ''}
      description={chosen ? personOf(chosen) : ''}>
      {chosen && <NextStep key={chosen.id + chosen.status} request={chosen} busy={busy} onSave={async to => {
        await save({type: 'request', request: chosen, to}, `Request marked “${REQUEST_STATUS[to]}”.`);
        setChosen(null);
      }}/>}
    </Dialog>
  </section>;
}

function NextStep({request, busy, onSave}: {request: PrivacyRequest; busy: boolean; onSave: (to: Step) => Promise<void>}) {
  const [outcome, setOutcome] = useState<Step>('completed');
  if (request.status === 'received') return <div className="panel-stack">
    <p>Start the review when you begin working on it. They’ll see “In review”, and can’t cancel it after that.</p>
    <button type="button" className="button primary" disabled={busy} onClick={() => void onSave('in_review')}>Start review</button>
  </div>;
  return <div className="panel-stack">
    <Segmented label="Outcome" value={outcome} onChange={setOutcome} disabled={busy}
      options={[{value: 'completed', label: 'Completed'}, {value: 'closed', label: 'Closed'}]}/>
    <p>{outcome === 'closed' ? 'Use this when nothing can be done. Email them the reason first.'
      : request.kind === 'account_deletion' || request.kind === 'erasure' ? 'Only after the data is deleted. This records the result and doesn’t delete anything.'
      : 'Only after you’ve sent the answer or made the correction. This records the result.'}</p>
    <button type="button" className="button primary" disabled={busy} onClick={() => void onSave(outcome)}>Mark as {outcome}</button>
  </div>;
}
