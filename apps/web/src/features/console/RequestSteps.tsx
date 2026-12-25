import {useState} from 'react';
import {formatDate} from '../../lib/format';
import {HOLD_REASONS, type Change, type PrivacyRequest} from './consoleData';
import {HoldForm} from './HoldForm';
import {TellThem} from './TellThem';

type Choice = 'overview' | 'complete' | 'close' | 'hold';
interface Props {request: PrivacyRequest; busy: boolean; onSave: (change: Change, done: string) => Promise<void>}

const COMPLETE = {
  access: 'Only after you’ve sent the answer.', rectification: 'Only after you’ve made the correction and told them.',
  erasure: 'Only after the data is removed or blocked, and you’ve told them. This records the result and doesn’t remove anything.',
  account_deletion: 'The account is gone. This records the result.',
};

/** One step at a time. Nothing is chosen in advance, and each result needs its own confirmation. */
export function RequestSteps({request, busy, onSave}: Props) {
  const [choice, setChoice] = useState<Choice>('overview');
  const back = <button type="button" className="button secondary" disabled={busy} onClick={() => setChoice('overview')}>Back</button>;
  if (request.notify) return <TellThem request={request} address={request.notify} busy={busy} onTold={() => void onSave({type: 'told', request}, 'Marked as told. Their address is removed.')}/>;
  switch (choice) {
    case 'hold': return <HoldForm request={request} busy={busy} back={back} onHold={(reason, until) => void onSave({type: 'hold', request, reason, until}, 'Request on hold.')}/>;
    case 'complete': return <div className="panel-stack"><p>{COMPLETE[request.kind]}</p>
      <div className="button-row stretch">{back}<button type="button" className="button primary" disabled={busy}
        onClick={() => void onSave({type: 'request', request, to: 'completed'}, 'Request marked “Completed”.')}>Mark as completed</button></div></div>;
    case 'close': return <div className="panel-stack"><p>Use this when nothing can be done, or when they changed their mind. Email them the reason first.{request.kind === 'account_deletion' && ' Their account stays.'}</p>
      <div className="button-row stretch">{back}<button type="button" className="button primary" disabled={busy}
        onClick={() => void onSave({type: 'request', request, to: 'closed'}, 'Request marked “Closed”.')}>Mark as closed</button></div></div>;
    case 'overview': return <Overview request={request} busy={busy} onSave={onSave} onChoose={setChoice}/>;
  }
}

function Overview({request, busy, onSave, onChoose}: Props & {onChoose: (choice: Choice) => void}) {
  const reviewing = request.status === 'in_review';
  const accountIsThere = request.kind === 'account_deletion' && request.email !== null;
  return <div className="panel-stack">
    <dl className="facts">
      <div><dt>Received</dt><dd>{formatDate(request.received)}</dd></div>
      <div><dt>Due</dt><dd>{formatDate(request.due_on)}</dd></div>
      {request.hold_reason && <div><dt>On hold</dt><dd>{HOLD_REASONS[request.hold_reason]}</dd></div>}
      {request.hold_until && <div><dt>Look again</dt><dd>{formatDate(request.hold_until)}</dd></div>}
    </dl>
    {request.hold_reason ? <>
      <p>It can’t be completed while it is on hold.</p>
      <button type="button" className="button primary" disabled={busy} onClick={() => void onSave({type: 'release', request}, 'Hold released.')}>Release the hold</button>
    </> : reviewing ? <>
      {accountIsThere ? <DeletionCommand id={request.id}/>
        : <button type="button" className="button primary" disabled={busy} onClick={() => onChoose('complete')}>Complete…</button>}
      <div className="button-row stretch">
        <button type="button" className="button secondary" disabled={busy} onClick={() => onChoose('hold')}>Put on hold…</button>
        <button type="button" className="button secondary" disabled={busy} onClick={() => onChoose('close')}>Close…</button>
      </div>
    </> : <>
      <p>Start when you begin working on it. Check that the account’s owner asked. They see “In review” and can’t cancel it after that.</p>
      <button type="button" className="button primary" disabled={busy} onClick={() => void onSave({type: 'request', request, to: 'in_review'}, 'Request marked “In review”.')}>Start review</button>
      <button type="button" className="button secondary" disabled={busy} onClick={() => onChoose('hold')}>Put on hold…</button>
    </>}
  </div>;
}

/** The deletion itself never runs from a browser. The command shows what goes and what stays before it acts. */
function DeletionCommand({id}: {id: string}) {
  const [copied, setCopied] = useState('');
  return <>
    <p>Run the deletion command with this number. It first shows what goes and what stays, and completes the request when it is done.</p>
    <code className="console-number">{id}</code>
    <button type="button" className="button primary" onClick={() => void navigator.clipboard.writeText(id)
      .then(() => setCopied('Copied.'), () => setCopied('Copy it by hand.'))}>Copy request number</button>
    <p role="status" className="field-hint">{copied}</p>
  </>;
}
