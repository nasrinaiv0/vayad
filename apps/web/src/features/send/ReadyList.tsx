import {useState} from 'react';
import {Check, Ellipsis, Pencil, Share2, SkipForward} from 'lucide-react';
import {MenuButton} from '../../components/ui/MenuButton';
import {Icon} from '../../components/ui/primitives';
import {useToast} from '../../components/ui/Toast';
import {useDeviceRecords} from '../../lib/deviceRecords';
import {dotted, formatDate, formatDecimal, localToday} from '../../lib/format';
import {useProfile} from '../../lib/profile';
import type {Route} from '../../lib/router';
import {channelLabel} from '../automation/channels';
import {changeCard} from '../clients/clientCards';
import {openExternal} from '../share/handOver';
import {deliver, deliverCopy, useShareAccess} from '../share/shareAccess';
import {buttonFor, placeIcon, thisDevice, wayTo, type Place} from './apps';
import type {Channel} from './links';
import {settleMessage} from './plans';
import type {Ready} from './ready';
import {labelOf, reachOf, reminderFacts, reminderSubject} from './reminderMessage';
import {SendFlow} from './SendFlow';
import {usePlans} from './usePlans';
import {openingOf} from './WriteStep';
import './ready.css';

type Open = {ready: Ready; at: 'opened' | 'write' | 'choose'; closed?: string | undefined};
const LONGEST_MS = 15_000;

/** One message for each client, one tap away from the app it goes through. */
export function ReadyList({owner, ready, onOpen, named = true}: {owner: string; ready: readonly Ready[]; onOpen: (route: Route) => void;
  /** False on a client's own page, where every row is about them. */
  named?: boolean}) {
  const [open, setOpen] = useState<Open | null>(null);
  // The sheet follows the list, so a payment that arrives meanwhile changes the amount there too.
  const shown = open && {...open, ready: ready.find(({plan}) => plan.id === open.ready.plan.id) ?? open.ready};
  return <>
    <ul className="rows ready-rows">{ready.map(one => <ReadyRow key={one.plan.id + one.step.position} owner={owner} ready={one} named={named} onOpen={onOpen} onSheet={(at, closed) => setOpen({ready: one, at, closed})}/>)}</ul>
    {shown && <ReadySheet key={shown.ready.plan.id + shown.at} owner={owner} {...shown} onClose={() => setOpen(null)}/>}
  </>;
}

/** What both ways of opening a message share: the check that it is still due, and what the person says afterwards. */
function useReady(owner: string, {plan, step}: Ready, onGone?: () => void) {
  const toast = useToast();
  const {change, reload} = usePlans(owner);
  /** A payment may have arrived on another device since this list was read. */
  const confirm = async () => {
    const now = (await reload()).find(({id}) => id === plan.id);
    if (now?.ready === step.position && now.balance === plan.balance && now.due_date === plan.due_date) return;
    // Without anything left to send, the row is gone and can't say so itself.
    if (!now || now.ready === null) {
      toast('This reminder isn’t needed anymore.', 'info');
      onGone?.();
    }
    await deliver(() => Promise.reject(new Error('changed')), 'This reminder just changed. Look at it again before you send it.');
  };
  const settle = (channel: Channel, sent: boolean) => change((account, signal) => settleMessage(account, plan.id, step.position, {channel, sent}, signal));
  const said = async (sent: boolean) => {
    try {
      await settle(step.channel, sent);
      toast(sent ? 'Marked as sent' : 'Skipped', 'success');
    } catch { toast('Vayad couldn’t save this. Try again.', 'error'); }
  };
  return {confirm, settle, said};
}

function ReadyRow({owner, ready, named, onOpen, onSheet}: {owner: string; ready: Ready; named: boolean; onOpen: (route: Route) => void; onSheet: (at: Open['at'], closed?: string) => void}) {
  const {plan, step} = ready;
  const {client} = plan;
  const {state} = useProfile();
  const {assertCurrent} = useDeviceRecords();
  const [device] = useState(thisDevice);
  const {confirm, said} = useReady(owner, ready);
  const {share, checking, message} = useShareAccess({open: true, version: plan.id, assertDocument: assertCurrent, onStale: () => undefined});
  const facts = reminderFacts(plan, state), to = reachOf(plan);
  const opening = facts && openingOf(step.channel, to, step.words, facts, reminderSubject(plan, facts.business), device);
  const elsewhere = 'unavailable' in wayTo(step.channel, to, {text: '', short: '', subject: ''}, device);

  /** Straight to the app when nothing is missing. Otherwise the sheet asks for it first. */
  const go = () => {
    if (elsewhere) onSheet('choose');
    else if (!opening) onSheet('write');
    else void share(async access => {
      const approved = Promise.all([access, confirm()]).then(() => undefined);
      if (opening.paste) await deliverCopy(opening.text, approved, 'Copying isn’t available here. Open the message and copy it yourself.');
      await approved;
      onSheet('opened', openExternal(opening.href) ? undefined : opening.href);
    });
  };
  const title = named && client ? client.name : labelOf(plan);
  const late = plan.due_date < localToday();
  const day = formatDate(plan.due_date, 'short');
  const words = <><strong dir="auto">{title}</strong>
    <small>{dotted(named && client !== null && labelOf(plan), formatDecimal(plan.currency, plan.balance), late ? `was due ${day}` : `due ${day}`)}</small></>;
  return <li className="ready-row">
    <span className="row-icon"><Icon as={placeIcon(step.channel)} size={18}/></span>
    {named && client ? <button type="button" className="row-main ready-client" onClick={() => onOpen({view: 'client', id: client.id})}>{words}</button> : <span className="row-main">{words}</span>}
    <button type="button" className="button secondary small ready-go" aria-disabled={checking} onClick={go}>{elsewhere ? 'Choose another app' : buttonFor(step.channel, opening?.paste ?? false)}</button>
    <MenuButton label={`More for ${title}`} icon={Ellipsis} className="in-row" items={[
      {label: 'Edit the message', icon: Pencil, act: () => onSheet('write')},
      {label: 'Choose another app', icon: Share2, act: () => onSheet('choose')},
      {label: 'Mark as sent', icon: Check, act: () => void said(true)},
      {label: 'Skip this one', icon: SkipForward, act: () => void said(false)}]}/>
    <p role="status" className="ready-status">{message}</p>
  </li>;
}

function ReadySheet({owner, ready, at, closed, onClose}: Open & {owner: string; onClose: () => void}) {
  const {plan, step} = ready;
  const {client} = plan;
  const {state} = useProfile();
  const {assertCurrent} = useDeviceRecords();
  const toast = useToast();
  const {confirm, settle} = useReady(owner, ready, onClose);
  const facts = reminderFacts(plan, state);
  const sent = async (place: Place) => {
    await settle(place === 'share' || place === 'copy' ? step.channel : place, true);
    onClose();
    const next = plan.steps.find(({position}) => position > step.position);
    toast(next ? `Marked as sent. The next one is ready on ${formatDate(next.send_on, 'short')}.` : 'Marked as sent', 'success');
  };
  return <SendFlow client={client?.name ?? ''} to={reachOf(plan)} preferred={client?.channel || step.channel} known facts={facts} words={step.words}
    subject={reminderSubject(plan, facts?.business ?? '')} first={at === 'choose' ? undefined : step.channel} opened={at === 'opened'} closed={closed}
    version={plan.id} assertDocument={assertCurrent} confirm={confirm} onClose={onClose} onSent={sent}
    onKeep={async patch => { if (client) await changeCard({owner, paid: true, assertDeviceSession: assertCurrent}, client.id, patch, AbortSignal.timeout(LONGEST_MS)); }}/>;
}
