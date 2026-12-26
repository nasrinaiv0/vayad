import {useState} from 'react';
import {Dialog} from '../../components/ui/Dialog';
import {ConnectMailboxDialog, MailboxMark} from '../mailboxes/ConnectMailboxDialog';
import {MAILBOX_NAME, usesSignIn, type Mailbox, type MailboxList, type MailboxProvider} from '../mailboxes/mailboxApi';
import {AcceptReading} from './AcceptReading';
import {canFollowUp, type FollowUps} from './followUps';

type Step = {at: 'choose'} | {at: 'connect'; provider: MailboxProvider; again?: Mailbox} | {at: 'accept'; provider: MailboxProvider; box?: Mailbox};

/** An app password that stopped working has to be replaced before anything can be read with it. Google and Microsoft do that on their own page. */
const firstStep = (box: Mailbox): Step => box.ready || usesSignIn(box.provider) ? {at: 'accept', provider: box.provider, box} : {at: 'connect', provider: box.provider, again: box};

/** Choose a mailbox, connect it if it is new, then read and accept one page. */
export function TurnOn({owner, mailboxes, data, only, onClose, onDone}: {
  owner: string; mailboxes: MailboxList; data: FollowUps; only?: Mailbox | undefined; onClose: () => void; onDone: (box: Mailbox) => void;
}) {
  const [step, setStep] = useState<Step>(only ? firstStep(only) : {at: 'choose'});
  const back = only ? undefined : () => setStep({at: 'choose'});
  if (step.at === 'accept') return <AcceptReading key={step.provider} owner={owner} provider={step.provider} box={step.box} version={data.version} onBack={back} onClose={onClose} onAccepted={onDone}/>;
  if (step.at === 'connect') return <ConnectMailboxDialog owner={owner} providers={mailboxes.providers} start={step.provider} again={step.again} onBack={back} onClose={onClose}
    onConnected={box => canFollowUp(box, data) ? onDone(box) : setStep({at: 'accept', provider: box.provider, box})}/>;
  const known = mailboxes.items.filter(box => !canFollowUp(box, data) && data.providers.includes(box.provider));
  return <Dialog open size="sm" title="Choose your mailbox" description="Reminders come from this address." onClose={onClose}>
    <ul className="card grouped mail-list">
      {known.map(box => <li key={box.id} className="grouped-row-wrap"><button type="button" className="grouped-row" onClick={() => setStep(firstStep(box))}>
        <MailboxMark provider={box.provider}/><span className="grouped-label"><span className="mail-address">{box.address}</span><small>{box.ready ? 'Connected' : 'Connect again'}</small></span></button></li>)}
      {mailboxes.providers.map(({id, available}) => {
        const open = available && data.providers.includes(id);
        return <li key={id} className="grouped-row-wrap"><button type="button" className="grouped-row" disabled={!open}
          onClick={() => setStep(usesSignIn(id) ? {at: 'accept', provider: id} : {at: 'connect', provider: id})}>
          <MailboxMark provider={id}/><span className="grouped-label">{MAILBOX_NAME[id]}{!open && <small>Not available yet</small>}</span></button></li>;
      })}
    </ul>
  </Dialog>;
}
