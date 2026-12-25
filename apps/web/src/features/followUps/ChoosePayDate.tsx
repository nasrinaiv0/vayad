import {useCallback, useEffect, useId, useState, type FormEvent} from 'react';
import type {components} from '../../schema';
import {BrandMark} from '../../components/ui/BrandMark';
import {Glide} from '../../components/ui/Glide';
import {EmptyState, moveRadio} from '../../components/ui/primitives';
import {ApiError, hasFields, isAbort, isInt, isString, nullable, postJson, type Guard} from '../../lib/api';
import {formatDate} from '../../lib/format';
import {useApplyPreferences} from '../../lib/preferences';
import './payDate.css';

type PayDate = components['schemas']['PayDate'];
type State = {status: 'loading'} | {status: 'closed'} | {status: 'error'; message: string} | {status: 'ready'; data: PayDate};

const isDay = (v: unknown) => isString(v) && /^\d{4}-\d{2}-\d{2}$/.test(v);
const isPayDate: Guard<PayDate> = (v): v is PayDate => hasFields(v, {business: isString, label: isString, amount: isString, due_date: isDay,
  pay_on: nullable(isDay), choices_left: isInt, earliest: isDay, latest: isDay});
const PATH = '/api/v1/pay-date/';
const WEEKS = [[6, 'In 7 days'], [13, 'In 14 days'], [29, 'In 30 days']] as const;
/** `earliest` is tomorrow in the business's own time zone. */
const from = (day: string, days: number) => new Date(Date.parse(day) + days * 86_400_000).toISOString().slice(0, 10);
const reason = (error: unknown) => error instanceof ApiError ? error.message : 'This page didn’t load. Check your connection.';

/** The client's page behind "Choose when to pay". No account, no payment, and nothing changes until they confirm. */
export function ChoosePayDate({token}: {token: string}) {
  useApplyPreferences();
  const [state, setState] = useState<State>({status: 'loading'});
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    document.title = 'Choose when to pay';
    const controller = new AbortController();
    setState({status: 'loading'});
    postJson(PATH + 'lookup', {token}, isPayDate, controller.signal).then(data => setState({status: 'ready', data})).catch((error: unknown) => {
      if (controller.signal.aborted || isAbort(error)) return;
      setState(error instanceof ApiError && [404, 422].includes(error.status) ? {status: 'closed'} : {status: 'error', message: reason(error)});
    });
    return () => controller.abort();
  }, [token, attempt]);
  const show = useCallback((data: PayDate) => setState({status: 'ready', data}), []);
  return <main className="pay-date">
    <div className="card pay-date-card" aria-busy={state.status === 'loading'}>
      {state.status === 'loading' ? <div className="pay-date-loading" role="status"><span className="visually-hidden">Loading</span><span className="skeleton"/><span className="skeleton"/><span className="skeleton"/></div>
        : state.status === 'closed' ? <EmptyState level={1} title="This link is no longer open">Reply to the email you got, and the business will help you.</EmptyState>
        : state.status === 'error' ? <EmptyState level={1} title="This page didn’t load" action={<button type="button" className="button primary" onClick={() => setAttempt(n => n + 1)}>Try again</button>}>{state.message}</EmptyState>
        : <Choice token={token} data={state.data} onSaved={show}/>}
    </div>
    <p className="pay-date-brand"><BrandMark size={20}/>Sent with Vayad</p>
  </main>;
}

function Choice({token, data, onSaved}: {token: string; data: PayDate; onSaved: (data: PayDate) => void}) {
  const id = useId();
  const [changing, setChanging] = useState(data.pay_on === null);
  const options = WEEKS.map(([days, label]) => ({value: from(data.earliest, days), label})).filter(option => option.value <= data.latest);
  const [picked, setPicked] = useState(options[0]?.value ?? data.earliest);
  const [other, setOther] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function confirm(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (!picked || picked < data.earliest || picked > data.latest) { setError(`Choose a date from ${formatDate(data.earliest)} to ${formatDate(data.latest)}.`); return; }
    setBusy(true);
    setError('');
    try {
      onSaved(await postJson(PATH + 'choose', {token, date: picked}, isPayDate));
      setChanging(false);
    } catch (caught) { setError(reason(caught)); }
    setBusy(false);
  }

  const head = <header className="pay-date-head">
    <p dir="auto">{data.business}</p>
    <strong className="pay-date-amount">{data.amount}</strong>
    <p>{/^estimate/i.test(data.label) ? data.label : 'Estimate ' + data.label}, due {formatDate(data.due_date)}</p>
  </header>;

  if (!changing && data.pay_on) return <>{head}
    <EmptyState level={1} small art="happy" live title={`You chose ${formatDate(data.pay_on)}`}
      action={data.choices_left > 0 ? <button type="button" className="button secondary" onClick={() => setChanging(true)}>Change the date</button> : undefined}>
      {`${data.business} can see this. You’ll get a reminder that day, and one more a week later.`}</EmptyState>
    <Notes data={data}/></>;

  return <>{head}
    <form className="pay-date-form" onSubmit={event => void confirm(event)} noValidate>
      <h1 id={id}>Choose when to pay</h1>
      <div className="pay-date-options" role="radiogroup" aria-labelledby={id} onKeyDown={moveRadio}>
        {options.map(option => {
          const checked = !other && picked === option.value;
          return <button key={option.value} type="button" role="radio" aria-checked={checked} tabIndex={checked ? 0 : -1} disabled={busy}
            onClick={() => { setOther(false); setPicked(option.value); setError(''); }}><span>{option.label}</span><small>{formatDate(option.value)}</small></button>;
        })}
        <button type="button" role="radio" aria-checked={other} tabIndex={other ? 0 : -1} disabled={busy} onClick={() => { setOther(true); setError(''); }}><span>Another date</span></button>
        <Glide to="chosen"/>
      </div>
      {other && <label className="field"><span className="field-label">Date</span>
        <input type="date" min={data.earliest} max={data.latest} value={picked} readOnly={busy} onChange={event => { setPicked(event.target.value); setError(''); }}/></label>}
      {error && <p role="alert" className="inline-error">{error}</p>}
      <button type="submit" className="button primary block" disabled={busy}>{busy ? 'Saving…' : picked ? `Pay on ${formatDate(picked)}` : 'Choose a date'}</button>
    </form>
    <Notes data={data}/></>;
}

function Notes({data}: {data: PayDate}) {
  return <p className="fine-print">This page takes no payment, and the due date stays {formatDate(data.due_date)}. This is an estimate, not a tax invoice.
    {data.choices_left < 3 && data.choices_left > 0 ? ` You can change the date ${data.choices_left === 1 ? 'once' : 'twice'} more.` : ''}</p>;
}
