import {useCallback, useEffect, useRef, useState} from 'react';
import {BrandMark} from '../../components/ui/BrandMark';
import {EmptyState} from '../../components/ui/primitives';
import {isAbort} from '../../lib/api';
import {t} from '../../lib/i18n';
import {useApplyPreferences} from '../../lib/preferences';
import {OpenChat} from './OpenChat';
import {isClosedLink, readChoice, reminderError, sayYes, stopReminders, type ReminderChoice} from './remindersApi';
import {WAY_NAME} from './ways';
import './reminders.css';

type State = {status: 'loading'} | {status: 'closed'} | {status: 'error'; message: string} | {status: 'ready'; data: ReminderChoice};

/** The client's own page for reminders in an app. No account. Opening it changes nothing, and stopping always works. */
export function RemindersPage({token}: {token: string}) {
  useApplyPreferences();
  const [state, setState] = useState<State>({status: 'loading'});
  const [attempt, setAttempt] = useState(0);
  const opened = state.status === 'ready' && state.data.link ? state.data : null;

  useEffect(() => {
    document.title = t('Your reminders');
    const controller = new AbortController();
    readChoice(token, controller.signal).then(data => setState({status: 'ready', data})).catch((error: unknown) => {
      if (controller.signal.aborted || isAbort(error)) return;
      setState(isClosedLink(error) ? {status: 'closed'} : {status: 'error', message: reminderError(error)});
    });
    return () => controller.abort();
  }, [token, attempt]);

  /** The chat was opened in another app. Coming back shows whether it worked, and keeps the button until it did. */
  const look = useCallback(async () => {
    const latest = await readChoice(token, AbortSignal.timeout(10_000));
    setState(now => now.status === 'ready' && now.data.link && latest.state === 'waiting' ? now : {status: 'ready', data: latest});
    return latest.state === 'agreed';
  }, [token]);
  useEffect(() => {
    if (!opened) return undefined;
    const back = () => { if (!document.hidden) look().catch(() => { /* the button to check is still there */ }); };
    document.addEventListener('visibilitychange', back);
    return () => document.removeEventListener('visibilitychange', back);
  }, [opened, look]);

  return <main className="reminders">
    <div className="card reminders-card" aria-busy={state.status === 'loading'}>
      {state.status === 'loading' ? <div className="reminders-loading" role="status"><span className="visually-hidden">{t('Loading')}</span><span className="skeleton"/><span className="skeleton"/><span className="skeleton"/></div>
        : state.status === 'closed' ? <EmptyState level={1} title={t('This link is no longer open')}>{t('Nothing is sent to you. The business can send you a new link.')}</EmptyState>
        : state.status === 'error' ? <EmptyState level={1} title={t('This page didn’t load')} action={<button type="button" className="button primary" onClick={() => { setState({status: 'loading'}); setAttempt(n => n + 1); }}>{t('Try again')}</button>}>{state.message}</EmptyState>
        : <Choice token={token} data={state.data} onChanged={data => setState({status: 'ready', data})} onLook={look}/>}
    </div>
    <p className="reminders-brand"><BrandMark size={20}/>{t('Sent with Vayad')}</p>
  </main>;
}

function Choice({token, data, onChanged, onLook}: {token: string; data: ReminderChoice; onChanged: (data: ReminderChoice) => void; onLook: () => Promise<boolean>}) {
  const heading = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState<'yes' | 'stop' | null>(null);
  const [error, setError] = useState('');
  const business = data.business || t('This business'), app = WAY_NAME[data.way];

  async function act(what: 'yes' | 'stop') {
    if (busy) return;
    setBusy(what);
    setError('');
    try {
      onChanged(await (what === 'yes' ? sayYes(token) : stopReminders(token)));
      heading.current?.focus();
    } catch (caught) { setError(reminderError(caught)); }
    setBusy(null);
  }
  const stop = <button type="button" className="button secondary block" disabled={busy !== null} onClick={() => void act('stop')}>{busy === 'stop' ? t('Stopping…') : t('Stop these reminders')}</button>;
  const problem = error && <p role="alert" className="inline-error">{error}</p>;

  if (data.state === 'agreed') return <div ref={heading} tabIndex={-1} className="reminders-step">
    <EmptyState level={1} small art="happy" live title={t('You’re all set')}>{t('{business} can now remind you by {app}.', {business, app})}</EmptyState>
    <Facts data={data}/>{problem}{stop}</div>;

  if (data.state === 'stopped') return <div ref={heading} tabIndex={-1} className="reminders-step">
    <EmptyState level={1} small live title={t('These reminders are off')}>{t('You won’t get automatic reminders from {business}, in any app or by email.', {business})}</EmptyState>
    {problem}
    {data.open && <button type="button" className="button secondary block" disabled={busy !== null} onClick={() => void act('yes')}>{t('Start them again')}</button>}</div>;

  if (data.link) return <div ref={heading} tabIndex={-1} className="reminders-step"><OpenChat data={data} business={business} onLook={onLook}/>{problem}{stop}</div>;

  if (!data.open) return <div ref={heading} tabIndex={-1} className="reminders-step">
    <EmptyState level={1} small title={t('This isn’t possible right now')}>{t('{business} can’t send reminders by {app} at the moment. Nothing is sent to you.', {business, app})}</EmptyState>
    {problem}{stop}</div>;

  return <div ref={heading} tabIndex={-1} className="reminders-step">
    <header className="reminders-head"><h1>{t('Get invoice reminders by {app}?', {app})}</h1>
      <p>{t('{business} would like to remind you about open invoices. Nothing is sent unless you say yes.', {business})}</p></header>
    <Facts data={data}/>
    {problem}
    <div className="reminders-answers">
      <button type="button" className="button primary block" disabled={busy !== null} onClick={() => void act('yes')}>{busy === 'yes' ? t('Saving…') : t('Yes, remind me here')}</button>
      <button type="button" className="button secondary block" disabled={busy !== null} onClick={() => void act('stop')}>{busy === 'stop' ? t('Saving…') : t('No, thanks')}</button>
    </div>
    <p className="fine-print">{data.number ? t('Say yes only if this is your number. The messages are about invoices, never ads.') : t('The messages are about invoices, never ads.')}</p>
  </div>;
}

/** What the client agrees to, in the order people ask it. */
function Facts({data}: {data: ReminderChoice}) {
  return <dl className="facts reminders-facts">
    {data.sender && <div><dt>{t('From')}</dt><dd dir="auto">{data.sender}</dd></div>}
    {data.number && <div><dt>{t('To')}</dt><dd dir="ltr">{data.number}</dd></div>}
    <div><dt>{t('How often')}</dt><dd>{t('At most 3 messages in 7 days')}</dd></div>
    <div><dt>{t('When')}</dt><dd>{t('Between 9:00 and 20:00, your time')}</dd></div>
    <div><dt>{t('How to stop')}</dt><dd>{data.way === 'sms' ? t('On this page, at any time') : t('Reply STOP, or use this page')}</dd></div>
  </dl>;
}
