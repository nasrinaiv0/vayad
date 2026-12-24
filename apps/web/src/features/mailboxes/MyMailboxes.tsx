import {useEffect, useRef, useState} from 'react';
import {CheckCircle2, ChevronRight, CircleAlert, Plus} from 'lucide-react';
import {Icon} from '../../components/ui/primitives';
import {PanelSkeleton} from '../../components/ui/Skeletons';
import {RETURN_TEXT} from '../mail/mailHooks';
import {FOLLOW_UPS, peekMailReturn, PERSONAL, takeMailReturn} from '../mail/mailReturn';
import {ConnectMailboxDialog, MailboxMark} from './ConnectMailboxDialog';
import {MailboxDialog} from './MailboxDialog';
import {completeMailbox, MAILBOX_NAME, mailboxError, useMailboxes, type Mailbox} from './mailboxApi';
import '../mail/mail.css';

type Notice = {tone: 'positive' | 'danger'; text: string};
type Sheet = {kind: 'connect'; again?: Mailbox} | {kind: 'manage'; box: Mailbox};

/** Settings › Connected Accounts › Email: the addresses this person sends invoices from. */
export function MyMailboxes({owner, onSignIn}: {owner: string | null; onSignIn: () => void}) {
  return owner ? <Connected key={owner} owner={owner}/> : <ul className="card grouped mail-accounts"><li className="grouped-row-wrap">
    <button type="button" className="grouped-row" onClick={onSignIn}><AddMark/><span className="grouped-label">Sign in to connect a mailbox<small>Send invoices from your own address</small></span></button>
  </li></ul>;
}

const AddMark = () => <span className="grouped-icon mail-add" aria-hidden="true"><Icon as={Plus} size={18}/></span>;

function Connected({owner}: {owner: string}) {
  const {state, reload, replace} = useMailboxes(owner);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  useReturn(owner, setNotice, reload);
  const connected = (box: Mailbox) => { setSheet(null); setNotice({tone: 'positive', text: `${box.address} is connected.`}); reload(); };

  return <>
    {notice && <p className={'mail-notice mail-notice-' + notice.tone} role={notice.tone === 'danger' ? 'alert' : 'status'}>
      <Icon as={notice.tone === 'positive' ? CheckCircle2 : CircleAlert} size={18}/><span>{notice.text}</span></p>}
    {state.status === 'loading' ? <PanelSkeleton label="Loading your mailboxes" rows={2}/>
      : state.status === 'error' ? <p className="mail-error" role="alert">{state.message} <button type="button" className="link-button" onClick={reload}>Try again</button></p>
      : <ul className="card grouped mail-accounts">
        {state.data.items.map(box => <MailboxRow key={box.id} box={box} onOpen={() => setSheet({kind: 'manage', box})}/>)}
        <li className="grouped-row-wrap"><button type="button" className="grouped-row" onClick={() => setSheet({kind: 'connect'})}>
          <AddMark/><span className="grouped-label">Connect a mailbox{state.data.items.length === 0 && <small>Send invoices from your own address</small>}</span></button></li>
      </ul>}
    {state.status === 'ready' && sheet?.kind === 'connect' && <ConnectMailboxDialog owner={owner} providers={state.data.providers} again={sheet.again}
      onClose={() => setSheet(null)} onConnected={connected}/>}
    {sheet?.kind === 'manage' && <MailboxDialog owner={owner} mailbox={sheet.box} onClose={() => setSheet(null)} onAgain={() => setSheet({kind: 'connect', again: sheet.box})}
      onRemoved={left => { setSheet(null); replace(left); setNotice({tone: 'positive', text: `${sheet.box.address} is disconnected.`}); }}/>}
  </>;
}

function MailboxRow({box, onOpen}: {box: Mailbox; onOpen: () => void}) {
  return <li className="grouped-row-wrap"><button type="button" className="grouped-row" onClick={onOpen}>
    <MailboxMark provider={box.provider}/>
    <span className="grouped-label"><span className="mail-address">{box.address}</span>
      <small className={box.ready ? undefined : 'mailbox-refused'}>{MAILBOX_NAME[box.provider]}{box.ready ? '' : ' · Connect again'}</small></span>
    <Icon as={ChevronRight} size={18}/></button></li>;
}

/** Finishes, exactly once, a sign-in that Google or Microsoft just sent the browser back from. */
function useReturn(owner: string, notify: (notice: Notice) => void, reload: () => void) {
  const started = useRef(false);
  useEffect(() => {
    const waiting = peekMailReturn();
    // A sign-in for a business workspace finishes on that provider's own page.
    if (started.current || !waiting || (waiting.workspace !== PERSONAL && (waiting.kind === 'code' || waiting.workspace === FOLLOW_UPS))) return;
    started.current = true;
    const back = takeMailReturn();
    if (!back) return;
    if (back.kind !== 'code' || back.owner !== owner) { notify({tone: 'danger', text: RETURN_TEXT[back.kind === 'code' ? 'stale' : back.kind]}); return; }
    notify({tone: 'positive', text: `Finishing your ${MAILBOX_NAME[back.provider]} connection…`});
    completeMailbox(owner, back.provider, back.code, back.state)
      .then(box => { notify({tone: 'positive', text: `${box.address} is connected.`}); reload(); })
      .catch((error: unknown) => notify({tone: 'danger', text: mailboxError(error)}));
  }, [owner, notify, reload]);
}

/** For an account whose Premium ended: what is still stored, and the way to delete it. Shows nothing otherwise. */
export function LeftoverMailboxes({owner}: {owner: string}) {
  const {state, replace} = useMailboxes(owner);
  const [open, setOpen] = useState<Mailbox | null>(null);
  if (state.status !== 'ready' || state.data.items.length === 0) return null;
  return <section className="settings-group" aria-labelledby="leftover-mailboxes">
    <h2 id="leftover-mailboxes">Connected mailboxes</h2>
    <ul className="card grouped mail-accounts">{state.data.items.map(box => <MailboxRow key={box.id} box={box} onOpen={() => setOpen(box)}/>)}</ul>
    {open && <MailboxDialog owner={owner} mailbox={open} onClose={() => setOpen(null)} onRemoved={left => { setOpen(null); replace(left); }}/>}
  </section>;
}
