import {useCallback, useEffect, useState} from 'react';
import {Dialog} from '../../components/ui/Dialog';
import {LoadingRegion, RowsSkeleton} from '../../components/ui/Skeletons';
import {ApiError} from '../../lib/api';
import {t} from '../../lib/i18n';
import {navigate} from '../../lib/router';
import type {Reach} from '../send/links';
import type {MessagePlan} from '../send/plans';
import {AskClient} from './AskClient';
import {appError, approveSending, askClient, readSending, stopSending, type Sending} from './messageApps';
import {PlannedText} from './PlannedText';
import {isWay, WAY_NAME, type Way} from './ways';

type State = {status: 'loading'} | {status: 'error'; message: string} | {status: 'ready'; data: Sending};
const NOBODY: Reach = {email: '', phone: '', messenger: '', instagram: '', telegram: ''};

/** Every reminder of one plan the way the client will read it, who sends it, and one button to hand it over to Vayad. */
export function SendForMeSheet({owner, plan, onClose, onChanged}: {owner: string; plan: MessagePlan; onClose: () => void; onChanged: () => void}) {
  const [state, setState] = useState<State>({status: 'loading'});
  const [attempt, setAttempt] = useState(0);
  const [asking, setAsking] = useState<{way: Way; link: string; business: string} | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    readSending(owner, plan.id, controller.signal).then(data => { if (!controller.signal.aborted) setState({status: 'ready', data}); })
      .catch((error: unknown) => { if (!controller.signal.aborted) setState({status: 'error', message: appError(error)}); });
    return () => controller.abort();
  }, [owner, plan.id, attempt]);

  const save = useCallback(async (work: () => Promise<Sending>) => {
    setBusy(true);
    setNote('');
    try { setState({status: 'ready', data: await work()}); onChanged(); } catch (error) {
      setNote(appError(error));
      if (error instanceof ApiError && error.status === 409) setAttempt(n => n + 1);  // shows what is different now
    }
    setBusy(false);
  }, [onChanged]);

  async function ask(client: string, way: Way) {
    setBusy(true);
    setNote('');
    try {
      const {ways, business} = await askClient(owner, client, way), link = ways.find(one => one.way === way)?.link;
      if (link) setAsking({way, link, business});
      setAttempt(n => n + 1);
    } catch (error) { setNote(appError(error)); }
    setBusy(false);
  }

  if (asking) return <AskClient key={asking.link} client={plan.client?.name ?? ''} business={asking.business} way={asking.way} link={asking.link} to={plan.client ?? NOBODY} preferred={plan.client?.channel ?? ''}
    onBack={() => setAsking(null)} onClose={onClose}/>;

  const data = state.status === 'ready' ? state.data : null;
  const mine = data?.messages.filter(one => one.open && one.result === null && (one.by === 'vayad' || one.why === 'new')) ?? [];
  const added = mine.some(({why}) => why === 'new');
  const client = data?.client || plan.client?.name || t('Your client');
  const toAsk = data?.messages.find(({why}) => why === 'ask' || why === 'asked')?.channel;
  const toConnect = data?.messages.some(({why}) => why === 'connect' || why === 'reconnect' || why === 'waiting');
  const on = data?.state === 'on', ready = mine.length > 0 && (!on || added);

  /** The one thing to do next. It is the main button until there is something Vayad can send. */
  const nextStep = (look: 'primary' | 'secondary') => data?.client_id && toAsk && isWay(toAsk)
    ? <button type="button" className={`button ${look} block`} disabled={busy} onClick={() => { if (data.client_id) void ask(data.client_id, toAsk); }}>{t('Ask {client} for a yes on {app}', {client, app: WAY_NAME[toAsk]})}</button>
    : toConnect && <button type="button" className={`button ${look} block`} onClick={() => { onClose(); navigate({view: 'settings', section: 'message-apps'}); }}>{t('Open Message apps')}</button>;

  return <Dialog open size="sm" title={t('Send for me')} busy={busy} onClose={onClose}
    {...(data ? {description: t('{invoice} for {client}, {amount} to pay', {invoice: data.label, client, amount: data.amount})} : {})}
    footer={data && <><p role="status" className="field-hint">{note}</p>
      {ready ? <button type="button" className="button primary block" disabled={busy} onClick={() => void save(() => approveSending(owner, plan.id, data.seen, mine.map(({position}) => position)))}>
        {busy ? t('Saving…') : t('Send these for me')}</button> : nextStep('primary')}
      {data.state !== 'off' && <button type="button" className="button secondary block" disabled={busy} onClick={() => void save(() => stopSending(owner, plan.id))}>{t('I’ll send them myself')}</button>}</>}>
    <div className="sheet-content send-for-me">
      {state.status === 'loading' ? <LoadingRegion label={t('Loading the reminders')}><RowsSkeleton rows={3}/></LoadingRegion>
        : state.status === 'error' ? <><p role="alert" className="inline-error">{state.message}</p><button type="button" className="button secondary" onClick={() => { setState({status: 'loading'}); setAttempt(n => n + 1); }}>{t('Try again')}</button></>
        : <>
          {state.data.state === 'changed' && <p className="connect-cost">{t('Something changed since you turned this on, so nothing goes out. Read the reminders again and turn it on once more.')}</p>}
          <ol className="planned-texts" aria-label={t('Reminders in order')}>{state.data.messages.map(one => <PlannedText key={one.position} message={one} client={client} on={on}/>)}</ol>
          {ready && nextStep('secondary')}
          <p className="fine-print">{t('Vayad sends between 9:00 and 20:00 where your client is, at most 3 messages in 7 days and 10 in 30 days. Nothing goes out once the invoice is paid or your client says stop.')}</p>
        </>}
    </div>
  </Dialog>;
}
