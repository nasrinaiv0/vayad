import {useEffect, useId, useRef, useState, type FormEvent} from 'react';
import {Dialog} from '../../../components/ui/Dialog';
import {ApiError} from '../../../lib/api';
import {formatDecimal, localToday} from '../../../lib/format';
import {amountExample, amountToType, typedAmount} from '../../../lib/typedAmount';
import {recordPayment, type ClientEstimate, type ClientProfile} from './clientProfile';

function failure(error: unknown): string {
  if (error instanceof ApiError && error.status === 409) return 'The balance changed. Close this, check the invoice and try again.';
  if (error instanceof ApiError && error.status === 422) return 'Check the amount and the date.';
  return 'Could not record this payment. Your entries are still here.';
}

/** Records money the person says they received. Vayad does not collect or verify it. */
export function PaymentDialog({owner, clientId, estimate, onClose, onSaved}: {
  owner: string; clientId: string; estimate: ClientEstimate; onClose: () => void; onSaved: (profile: ClientProfile) => void;
}) {
  // One number for every try, so a repeated request cannot record the payment twice.
  const [payment] = useState(() => crypto.randomUUID());
  const form = useId();
  const [typed, setTyped] = useState(() => amountToType(estimate.balance));
  const [unclear, setUnclear] = useState(false);
  const amount = typedAmount(typed, estimate.currency);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const operation = useRef<AbortController | null>(null);
  useEffect(() => () => operation.current?.abort(), []);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (operation.current) return;
    if (amount === null) {
      setUnclear(true);
      event.currentTarget.querySelector('input')?.focus();
      return;
    }
    const fields = new FormData(event.currentTarget);
    const controller = new AbortController();
    operation.current = controller;
    setBusy(true);
    setError('');
    try {
      const next = await recordPayment(owner, clientId, {id: payment, estimate_id: estimate.id,
        amount, paid_on: String(fields.get('paid_on') ?? '')}, controller.signal);
      if (!controller.signal.aborted) onSaved(next);
    } catch (reason) {
      if (!controller.signal.aborted) setError(failure(reason));
    } finally {
      operation.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return <Dialog open onClose={onClose} busy={busy} size="sm" title="Record a payment"
    description={`${estimate.number || 'Invoice'} · ${formatDecimal(estimate.currency, estimate.balance)} left to pay`}
    footer={<button type="submit" form={form} className="button primary block" disabled={busy}>{busy ? 'Saving…' : 'Record payment'}</button>}>
    <form id={form} className="form-stack" onSubmit={event => void save(event)}>
      <label className="field"><span className="field-label">Amount received ({estimate.currency})</span>
        <input inputMode="decimal" autoComplete="off" required value={typed} data-autofocus aria-invalid={unclear || undefined} aria-describedby={form + '-amount'}
          onChange={event => { setTyped(event.target.value); setUnclear(false); }}/></label>
      {unclear ? <p id={form + '-amount'} role="alert" className="inline-error">{`Write the amount like ${amountExample(estimate.currency)}.`}</p>
        : <p id={form + '-amount'} aria-live="polite" className="field-hint">{amount !== null && `Vayad records ${formatDecimal(estimate.currency, amount)}.`}</p>}
      <label className="field"><span className="field-label">Date received</span><input name="paid_on" type="date" required max={localToday()} defaultValue={localToday()}/></label>
      {error && <p role="alert" className="inline-error">{error}</p>}
      <p className="fine-print">For your own records. Vayad doesn’t collect or verify payments.</p>
    </form>
  </Dialog>;
}
