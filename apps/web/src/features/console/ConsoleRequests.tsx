import {useState} from 'react';
import {Dialog} from '../../components/ui/Dialog';
import {Badge, EmptyState} from '../../components/ui/primitives';
import {formatDate, localToday} from '../../lib/format';
import {REQUEST_KINDS, REQUEST_STATUS, isWaiting, type PrivacyRequest} from './consoleData';
import {RequestSteps} from './RequestSteps';
import type {Save} from './useConsole';

const personOf = (request: PrivacyRequest) => request.email ?? request.notify ?? 'Deleted account';
const isLate = (request: PrivacyRequest) => request.open && localToday() > request.due_on;

/** What waits for the owner, the first due on top, then what is done. The database keeps that order. */
export function ConsoleRequests({requests, busy, save}: {requests: PrivacyRequest[]; busy: boolean; save: Save}) {
  const [chosen, setChosen] = useState<PrivacyRequest | null>(null);
  if (!requests.length) return <EmptyState title="No privacy requests">When someone asks for their data, a correction or deletion, it appears here.</EmptyState>;
  const waiting = requests.filter(isWaiting);
  const done = requests.filter(request => !isWaiting(request));
  return <section className="panel-stack" aria-label="Privacy requests">
    {waiting.length > 0 ? <ul className="card grouped" aria-label="To do">{waiting.map(request => <li key={request.id} className="grouped-row-wrap">
      <button type="button" className="grouped-row" onClick={() => setChosen(request)}><RequestLine request={request}/></button></li>)}</ul>
      : <EmptyState small title="Nothing is waiting for you"/>}
    <p className="fine-print">People are told that we aim to finish within 30 days.</p>
    {done.length > 0 && <details className="card panel-card"><summary>Done ({done.length})</summary>
      <ul className="console-done">{done.map(request => <li key={request.id} className="grouped-row"><RequestLine request={request}/></li>)}</ul></details>}
    <Dialog open={chosen !== null} onClose={() => setChosen(null)} busy={busy} size="sm" title={chosen ? REQUEST_KINDS[chosen.kind] : ''}
      description={chosen ? personOf(chosen) : ''}>
      {chosen && <RequestSteps key={chosen.id} request={chosen} busy={busy} onSave={async (change, done) => {
        await save(change, done);
        setChosen(null);
      }}/>}
    </Dialog>
  </section>;
}

function RequestLine({request}: {request: PrivacyRequest}) {
  return <><span className="grouped-label">{REQUEST_KINDS[request.kind]}
    <small className="console-email">{personOf(request)}</small>
    <small>{request.open ? `Due ${formatDate(request.due_on)}` : `Received ${formatDate(request.received)}`}</small></span><StateBadge request={request}/></>;
}

function StateBadge({request}: {request: PrivacyRequest}) {
  if (request.notify) return <Badge tone="warning">Tell them</Badge>;
  if (request.open && request.hold_reason) return <Badge tone="warning">On hold</Badge>;
  if (isLate(request)) return <Badge tone="danger">Late</Badge>;
  return <Badge tone={request.status === 'received' ? 'accent' : 'neutral'}>{REQUEST_STATUS[request.status]}</Badge>;
}
