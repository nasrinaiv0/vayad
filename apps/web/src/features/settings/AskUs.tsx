import {useState} from 'react';
import {ChevronRight} from 'lucide-react';
import {Dialog} from '../../components/ui/Dialog';
import {REQUEST_NAMES, isOpen, type PrivacyRecord, type PrivacyRequest, type RequestKind} from './privacyRequestData';
import {RequestBadge, RequestProgress, receivedOn} from './RequestStatus';
import {formatDate} from '../../lib/format';
import type {PrivacyActions} from './usePrivacyRequests';

const ASK: Record<Exclude<RequestKind, 'account_deletion'>, {sub: string; text: string}> = {
  access: {sub: 'Ask what we hold about you',
    text: 'You can download your own records in Data & storage at any time. Send this for anything else we hold about you, or to ask how we use it.'},
  rectification: {sub: 'Ask us to change something that is wrong',
    text: 'You can change your invoices, clients and business details yourself. For anything else, send this and we will email you to ask what is wrong.'},
  erasure: {sub: 'Remove a part and keep your account',
    text: 'Send this to have a part of your data removed, or to stop us using it. We will email you to ask which part. Some records must stay, such as issued invoices.'},
};
const KINDS = ['access', 'rectification', 'erasure'] as const;

/** One row for each thing a person can ask. A row with an open request shows how far it is. */
export function AskUs({record, email, busy, send, cancel}: {record: PrivacyRecord; email: string | undefined} & Pick<PrivacyActions, 'busy' | 'send' | 'cancel'>) {
  const [chosen, setChosen] = useState<RequestKind | null>(null);
  const openOf = (kind: RequestKind) => record.requests.find(request => request.kind === kind && isOpen(request));
  const deletion = openOf('account_deletion');
  const earlier = record.requests.filter(request => !isOpen(request));
  const current = chosen && openOf(chosen);
  const close = () => setChosen(null);

  return <>
    <ul className="card grouped" aria-label="Privacy requests">
      {KINDS.filter(kind => record.available || openOf(kind)).map(kind => <li key={kind}>
        <RequestRow kind={kind} request={openOf(kind)} sub={ASK[kind].sub} onClick={() => setChosen(kind)}/></li>)}
      {deletion && <li><RequestRow kind="account_deletion" request={deletion} sub="" onClick={() => setChosen('account_deletion')}/></li>}
    </ul>
    {earlier.length > 0 && <details className="card panel-card"><summary>Earlier requests</summary>
      <dl className="facts">{earlier.map(request => <div key={request.id}><dt>{REQUEST_NAMES[request.kind]}, {receivedOn(request)}</dt>
        <dd><RequestBadge request={request}/></dd></div>)}</dl></details>}
    <Dialog open={chosen !== null} onClose={close} busy={busy} size="sm" title={chosen ? REQUEST_NAMES[chosen] : ''}>
      {current ? <>
        <RequestProgress request={current} email={email}/>
        {current.status === 'received' && <button type="button" className="button secondary" disabled={busy} onClick={() => void cancel(current.id).then(close)}>Cancel this request</button>}
      </> : chosen && chosen !== 'account_deletion' && <>
        <p>{ASK[chosen].text}</p>
        <p>A person answers it. We aim to finish within 30 days{email ? <> and will email <strong>{email}</strong></> : ' and will email you'}.</p>
        <button type="button" className="button primary" disabled={busy} onClick={() => void send(chosen).then(close)}>Send this request</button>
      </>}
    </Dialog>
  </>;
}

function RequestRow({kind, request, sub, onClick}: {kind: RequestKind; request: PrivacyRequest | undefined; sub: string; onClick: () => void}) {
  return <button type="button" className="grouped-row" onClick={onClick}>
    <span className="grouped-label">{REQUEST_NAMES[kind]}<small>{request ? 'We aim to finish by ' + formatDate(request.due_on) : sub}</small></span>
    {request ? <RequestBadge request={request}/> : <ChevronRight aria-hidden="true" size={18}/>}
  </button>;
}
