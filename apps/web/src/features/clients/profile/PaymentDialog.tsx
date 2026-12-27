import {useEffect, useId, useRef, useState, type FormEvent} from 'react';
import {AmountField} from '../../../components/ui/AmountField';
import {Dialog} from '../../../components/ui/Dialog';
import {ApiError} from '../../../lib/api';
import {HIGHEST_TOTAL, isMore, moneyRule, readAmount} from '../../../lib/amount';
import {formatDecimal, localToday} from '../../../lib/format';
import {currencyDigits} from '../../../lib/markets';
import {recordPayment, type ClientEstimate, type ClientProfile} from './clientProfile';

function failure(error: unknown): string {
  if (error instanceof ApiError && error.status === 409) return error.message.replace(/\.?$/, '. Close this and check the invoice.');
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
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const rule = moneyRule(currencyDigits(estimate.currency) ?? 2, false, HIGHEST_TOTAL);
  const [amount, setAmount] = useState(estimate.balance);
  const read = readAmount(amount, rule);
  const problem = 'problem' in read ? read.problem
    : isMore(read.value, estimate.balance) ? `That is more than the ${formatDecimal(estimate.currency, estimate.balance)} left to pay.` : '';
  const operation = useRef<AbortController | null>(null);
  useEffect(() => () => operation.current?.abort(), []);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (operation.current) return;
    if (problem || 'problem' in read) {
      event.currentTarget.querySelector<HTMLElement>('[aria-invalid=true]')?.focus();
      return;
    }
    const fields = new FormData(event.currentTarget);
    const controller = new AbortController();
    operation.current = controller;
    setBusy(true);
    setError('');
    try {
      const next = await recordPayment(owner, clientId, {id: payment, estimate_id: estimate.id,
        amount: read.value, paid_on: String(fields.get('paid_on') ?? '')}, controller.signal);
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
      <AmountField label={`Amount received (${estimate.currency})`} autoFocus value={amount} rule={rule} problem={problem} onChange={setAmount}
        hint={'value' in read && `${formatDecimal(estimate.currency, read.value)} will be recorded.`}/>
      <label className="field"><span className="field-label">Date received</span><input name="paid_on" type="date" required max={localToday()} defaultValue={localToday()}/></label>
      {error && <p role="alert" className="inline-error">{error}</p>}
      <p className="fine-print">For your own records. Vayad doesn’t collect or verify payments.</p>
    </form>
  </Dialog>;
}
