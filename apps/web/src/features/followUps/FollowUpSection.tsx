import {useEffect, useRef, useState} from 'react';
import {ChevronRight, Plus} from 'lucide-react';
import {EmptyState, Icon, Toggle} from '../../components/ui/primitives';
import {PanelSkeleton} from '../../components/ui/Skeletons';
import {useToast} from '../../components/ui/Toast';
import {FOLLOW_UPS, peekMailReturn, takeMailReturn} from '../mail/mailReturn';
import {RETURN_TEXT} from '../mail/mailHooks';
import {MailboxMark} from '../mailboxes/ConnectMailboxDialog';
import {completeMailbox, mailboxError, useMailboxes, type Mailbox, type MailboxList} from '../mailboxes/mailboxApi';
import {FollowUpDialog} from './FollowUpDialog';
import {canFollowUp, pauseAll, summary, useFollowUps, type FollowUp, type FollowUps} from './followUps';
import {TurnOn} from './TurnOn';
import '../mail/mail.css';
import './followUps.css';

/** Automation › Follow up automatically: turn it on once, then see what each client answered. */
export function FollowUpSection({owner, onInvoice}: {owner: string; onInvoice: () => void}) {
  const follow = useFollowUps(owner), boxes = useMailboxes(owner);
  const [error, setError] = useState('');
  useReturn(owner, setError, boxes.reload);
  const failed = [follow.state, boxes.state].find(state => state.status === 'error');
  return <section className="card follow-ups" aria-labelledby="follow-ups-title">
    {error && <p className="mail-error" role="alert">{error}</p>}
    {failed?.status === 'error' ? <><h2 id="follow-ups-title">Follow up automatically</h2>
        <p className="mail-error" role="alert">{failed.message} <button type="button" className="link-button" onClick={() => { follow.reload(); boxes.reload(); }}>Try again</button></p></>
      : follow.state.status === 'ready' && boxes.state.status === 'ready'
        ? <Ready owner={owner} data={follow.state.data} mailboxes={boxes.state.data} show={follow.show} reload={boxes.reload} onInvoice={onInvoice}/>
        : <><h2 id="follow-ups-title">Follow up automatically</h2><PanelSkeleton label="Loading your follow-ups" rows={2}/></>}
  </section>;
}

function Ready({owner, data, mailboxes, show, reload, onInvoice}: {
  owner: string; data: FollowUps; mailboxes: MailboxList; show: (data: FollowUps) => void; reload: () => void; onInvoice: () => void;
}) {
  const toast = useToast();
  const [turningOn, setTurningOn] = useState<{only?: Mailbox} | null>(null);
  const [open, setOpen] = useState<FollowUp | null>(null);
  const [busy, setBusy] = useState(false);
  const on = mailboxes.items.filter(box => canFollowUp(box, data));
  // A mailbox that stopped working, or that agreed to an older page, holds its follow-ups back.
  const stuck = mailboxes.items.filter(box => !canFollowUp(box, data) && data.items.some(item => item.status === 'active' && item.mailbox === box.address));

  async function pause(paused: boolean) {
    setBusy(true);
    try { show(await pauseAll(owner, paused)); toast(paused ? 'All follow-ups are paused' : 'Follow-ups are on', 'success'); }
    catch (caught) { toast(mailboxError(caught), 'error'); }
    setBusy(false);
  }

  return <>
    <header className="follow-ups-head"><h2 id="follow-ups-title">Follow up automatically</h2>
      {on.length > 0 && <Toggle label="Send follow-ups" checked={!data.paused} disabled={busy} onChange={value => void pause(!value)}/>}</header>
    {on.length === 0 && data.items.length === 0 ? <EmptyState small art="happy" title="Vayad reminds, reads the answer, and adjusts"
        action={<><span className="follow-ups-marks" aria-hidden="true">{data.providers.filter(id => id !== 'other').map(id => <MailboxMark key={id} provider={id}/>)}</span>
          <button type="button" className="button primary" onClick={() => setTurningOn({})}>Turn on follow-ups</button></>}>
        It reads only that client’s emails, just before each reminder.</EmptyState>
      : data.items.length === 0 ? <EmptyState small title="Nothing to follow up yet"
        action={<button type="button" className="button secondary" onClick={onInvoice}><Icon as={Plus} size={18}/>New invoice</button>}>Email an invoice to a client, then choose Follow up.</EmptyState>
      : <ul className="follow-ups-list" data-paused={data.paused || undefined}>{data.items.map(item => <Row key={item.id} item={item} onOpen={() => setOpen(item)}/>)}</ul>}
    {stuck.map(box => <p key={box.id} className="follow-ups-stuck"><span>Reminders from {box.address} are waiting.</span>
      <button type="button" className="link-button" onClick={() => setTurningOn({only: box})}>Turn on again</button></p>)}
    {data.items.length > 0 && data.paused && <p className="fine-print">Everything is paused. No reminders go out.</p>}
    {turningOn && <TurnOn owner={owner} mailboxes={mailboxes} data={data} only={turningOn.only} onClose={() => { setTurningOn(null); reload(); }}
      onDone={box => { setTurningOn(null); reload(); toast(`Follow-ups are on for ${box.address}`, 'success'); }}/>}
    {open && <FollowUpDialog owner={owner} item={open} onClose={() => setOpen(null)} onChanged={next => { setOpen(null); show(next); }}/>}
  </>;
}

function Row({item, onOpen}: {item: FollowUp; onOpen: () => void}) {
  const {text, tone} = summary(item);
  return <li><button type="button" className="follow-up-row" data-ended={item.status === 'ended' || undefined} onClick={onOpen}>
    <span className="follow-up-text"><strong>{item.client}</strong><small className={'tone-' + tone}>{text}</small></span>
    <span className="follow-up-amount"><span>{item.amount}</span><small>{item.label}</small></span>
    <Icon as={ChevronRight} size={18}/></button></li>;
}

/** Finishes, exactly once, the sign-in that was started from the accept page. */
function useReturn(owner: string, fail: (text: string) => void, reload: () => void) {
  const toast = useToast();
  const started = useRef(false);
  useEffect(() => {
    const waiting = peekMailReturn();
    if (started.current || waiting?.workspace !== FOLLOW_UPS) return;
    started.current = true;
    const back = takeMailReturn();
    if (!back) return;
    if (back.kind !== 'code' || back.owner !== owner) { fail(RETURN_TEXT[back.kind === 'code' ? 'stale' : back.kind]); return; }
    completeMailbox(owner, back.provider, back.code, back.state).then(box => {
      reload();
      if (box.reads_version) toast(`Follow-ups are on for ${box.address}`, 'success');
      else fail(`${box.address} can send, but reading wasn’t allowed, so follow-ups stay off. Turn them on again and leave every permission ticked.`);
    }).catch((error: unknown) => fail(mailboxError(error)));
  }, [owner, fail, reload, toast]);
}
