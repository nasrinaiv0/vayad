import {CircleCheck} from 'lucide-react';
import {Dialog} from '../../../components/ui/Dialog';
import {Icon} from '../../../components/ui/primitives';
import {formatDate} from '../../../lib/format';
import {nameOf, numberOf} from './StartRow';
import type {Failure, ReadyOffer} from './useStart';

const onFor = (count: number) => count === 1 ? 'Reminders are on for 1 invoice' : `Reminders are on for ${count} invoices`;
const leftOver = (count: number) => count === 1 ? '1 invoice didn’t start.' : `${count} invoices didn’t start.`;

/** What really started, where to find it, and a way to try the rest again. */
export function StartDone({started, failed, today, onClose, onRetry, onHome}: {
  started: readonly ReadyOffer[]; failed: readonly Failure[]; today: string; onClose: () => void; onRetry: () => void; onHome: () => void;
}) {
  const first = started.flatMap(({steps}) => steps.map(({send_on}) => send_on)).sort()[0], now = first === today;
  return <Dialog open size="sm" title={started.length ? onFor(started.length) : 'Nothing started'} onClose={onClose} footer={<div className="button-row stretch">
    {failed.length ? <><button type="button" className="button secondary" onClick={onClose}>Close</button><button type="button" className="button primary" autoFocus onClick={onRetry}>Try again</button></>
      : <>{now && <button type="button" className="button secondary" onClick={onHome}>Open Home</button>}<button type="button" className="button primary" autoFocus onClick={onClose}>Done</button></>}
  </div>}>
    <div className="start-done">
      {first && <><p className="start-count"><Icon as={CircleCheck} size={22}/><strong>{now ? 'The first message is ready today.' : `The first message is ready on ${formatDate(first, 'short')}.`}</strong></p>
        <p>You find each message under “Ready to send” on Home, in Notifications and on the client’s page.</p></>}
      {failed.length > 0 && <div role="alert"><p><strong>{leftOver(failed.length)}</strong></p>
        <ul className="start-list">{failed.map(({offer, reason}) => <li key={offer.invoice.root_id} className="start-row"><span className="row-main"><strong dir="auto">{nameOf(offer)}</strong>
          <small>{numberOf(offer)}</small><small className="start-reason">{reason}</small></span></li>)}</ul></div>}
    </div>
  </Dialog>;
}
