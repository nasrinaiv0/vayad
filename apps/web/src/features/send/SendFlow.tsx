import {useEffect, useId, useRef, useState, type ReactNode} from 'react';
import {Dialog} from '../../components/ui/Dialog';
import {Icon} from '../../components/ui/primitives';
import {LoadingRegion, RowsSkeleton} from '../../components/ui/Skeletons';
import {useToast} from '../../components/ui/Toast';
import {channelLabel} from '../automation/channels';
import type {Patch} from '../clients/useCard';
import {openExternal} from '../share/handOver';
import {deliver, deliverCopy, useShareAccess} from '../share/shareAccess';
import {buttonFor, choicesFor, openedWith, placeIcon, placeName, thisDevice, wayTo, type Place} from './apps';
import {AskStep} from './AskStep';
import type {Channel, Missing, Reach} from './links';
import {ShareStep, type PdfSource} from './ShareStep';
import {WayList} from './WayList';
import {openingOf, WriteStep, type Facts} from './WriteStep';
import './send.css';

type Step = {at: 'choose'} | {at: 'ask'; place: Channel; missing: Missing} | {at: 'write'; place: Place} | {at: 'pdf'} | {at: 'opened'; place: Place; closed?: string | undefined};

export interface SendFlowProps {
  client: string; to: Reach; preferred: Channel | '';
  /** False while the client's details are on their way. */
  known: boolean;
  /** Null while the amount is being worked out. */
  facts: Facts | null; words: string; subject: string;
  /** Hears every change of the words, for a list that keeps them. */
  onWords?: (words: string) => void;
  /** Opens with this app when the person already chose it. With `opened`, the app is open and only the question is left. */
  first?: Channel | undefined; opened?: boolean;
  /** The app's address when the browser kept it closed. A tap on a link opens it. */
  closed?: string | undefined;
  /** Vayad can send the email itself. */
  onEmail?: (() => void) | undefined;
  /** The PDF for another app. Without it, that way takes the text. */
  pdf?: PdfSource | undefined;
  /** Said below a message that leaves the PDF behind. */
  note?: string; problem?: ReactNode;
  version: unknown; assertDocument: () => void;
  /** Asked at the same time as the access check. Nothing leaves when it fails. */
  confirm?: () => Promise<void>;
  onKeep: (patch: Patch) => Promise<unknown>;
  onClose: () => void;
  /** The question stays open when this fails. */
  onSent: (place: Place) => void | Promise<void>;
}

/** One message on its way to one client: choose the app, read the message, open the app, and say whether it went out. */
export function SendFlow({client, to: known, preferred, known: loaded, facts, words: first, onWords, subject, first: start, opened = false, closed, onEmail, pdf, note, problem, version, assertDocument, confirm, onKeep, onClose, onSent}: SendFlowProps) {
  const form = useId();
  const toast = useToast();
  const body = useRef<HTMLDivElement>(null);
  const [device] = useState(thisDevice);
  const [added, setAdded] = useState<Partial<Reach>>({});
  const [words, setWords] = useState(first);
  const to = {...known, ...added};
  const stepTo = (place: Place, reach: Reach): Step => {
    const way = wayTo(place, reach, {text: '', short: '', subject: ''}, device);
    return place !== 'share' && place !== 'copy' && 'missing' in way ? {at: 'ask', place, missing: way.missing} : {at: 'write', place};
  };
  const [chosen, setStep] = useState<Step | undefined>(opened && start ? {at: 'opened', place: start, closed} : undefined);
  const [saving, setSaving] = useState(false);
  const step: Step = chosen ?? (start && loaded ? stepTo(start, to) : {at: 'choose'});
  const {share, checking, message, clearMessage} = useShareAccess({open: true, version, assertDocument, onStale: onClose});
  const go = (next: Step) => { clearMessage(); setStep(next); };

  // Each step replaces the last one in the same sheet, so the keyboard and a screen reader follow it there.
  useEffect(() => {
    const sheet = body.current?.closest('dialog');
    if (chosen) (sheet?.querySelector<HTMLElement>('[data-autofocus]') ?? sheet)?.focus();
  }, [chosen]);

  function choose(place: Place) {
    if (place === 'email' && onEmail) onEmail();
    else if (place === 'share' && pdf) go({at: 'pdf'});
    else go(stepTo(place, to));
  }
  async function answer(place: Channel, missing: Missing, value: string) {
    setAdded(all => ({...all, [missing]: value}));
    go({at: 'write', place});
    try { await onKeep({[missing]: value}); } catch { toast('Vayad couldn’t save this for your client. You can still send now.', 'info'); }
  }
  const opening = step.at === 'write' && facts ? openingOf(step.place, to, words, facts, subject, device) : null;
  const copy = (text: string, approved: Promise<void>) => deliverCopy(text, approved, 'Copying isn’t available here. Select the message and copy it yourself.');

  const open = (place: Place) => share(async access => {
    if (!opening) return;
    const approved = confirm ? Promise.all([access, confirm()]).then(() => undefined) : access;
    if (place === 'share') {
      await approved;
      let passed = false;
      await deliver(async () => { await navigator.share({title: subject, text: opening.text}); passed = true; }, 'The share window isn’t available. Try another way.');
      if (!passed) return;
    } else if (place === 'copy' || opening.paste) await copy(opening.text, approved);
    await approved;
    const went = !opening.href || openExternal(opening.href);
    setStep({at: 'opened', place, ...(went ? {} : {closed: opening.href})});
  });

  const back = () => go({at: 'choose'});
  async function sent(place: Place) {
    setSaving(true);
    try { await onSent(place); } catch { toast('Vayad couldn’t save that you sent it. Try again.', 'error'); setSaving(false); }
  }
  if (step.at === 'opened' && step.closed) return <Dialog open size="sm" onClose={onClose} onBack={() => go({at: 'write', place: step.place})} title={`Open ${placeName(step.place)}`}
    footer={<a className="button primary block" data-autofocus href={step.closed} target="_blank" rel="noopener noreferrer" onClick={event => {
      try { assertDocument(); setStep({at: 'opened', place: step.place}); } catch { event.preventDefault(); onClose(); }
    }}><Icon as={placeIcon(step.place)} size={18}/>Open {placeName(step.place)}</a>}>
    <div ref={body} className="send-after"><p>Your browser asks for one more tap. {placeName(step.place)} opens in a new tab with your message.</p></div>
  </Dialog>;
  if (step.at === 'opened') {
    const text = facts ? openingOf(step.place, to, words, facts, subject, device)?.text : undefined;
    return <Dialog open size="sm" onClose={onClose} busy={saving} onBack={() => go(step.place === 'share' && pdf ? {at: 'pdf'} : {at: 'write', place: step.place})} title="Did you send it?"
      footer={<div className="button-row stretch"><button type="button" className="button secondary" disabled={saving} onClick={onClose}>Not yet</button>
        <button type="button" className="button primary" data-autofocus disabled={saving} onClick={() => void sent(step.place)}>Yes, sent</button></div>}>
      <div ref={body} className="send-after"><p>{openedWith(step.place)}</p>
        {text && step.place !== 'copy' && <button type="button" className="link-button" onClick={() => void share(approved => copy(text, approved), 'The message is copied.')}>Copy the message</button>}
        <p role="status" className="field-hint">{message}</p></div>
    </Dialog>;
  }

  const title = step.at === 'choose' ? 'Send' : step.at === 'pdf' ? placeName('share') : placeName(step.place);
  return <Dialog open size="sm" onClose={onClose} onBack={step.at === 'choose' ? undefined : back} title={title}
    {...(step.at === 'choose' ? {description: 'How do you want to send it?'} : {})}
    footer={step.at === 'ask' ? <button type="submit" form={form} className="button primary block">Continue</button>
      : step.at === 'write' && <><p role="status" className="field-hint">{message}</p>
        <button type="button" className="button primary block" data-autofocus disabled={!opening} aria-disabled={checking} onClick={() => void open(step.place)}>
          <Icon as={placeIcon(step.place)} size={18}/>{buttonFor(step.place, opening?.paste ?? false)}</button></>}>
    <div ref={body} className="sheet-content">
      {step.at === 'choose' && (loaded ? <WayList choices={choicesFor(to, preferred, device)} to={to} preferred={preferred} withPdf={onEmail !== undefined} onChoose={choose}
        extra={typeof navigator.share === 'function' ? {place: 'share', sub: pdf ? 'Sends the PDF' : 'Any app on this device'} : {place: 'copy', sub: 'Paste it in any app'}}/>
        : <LoadingRegion label="Loading the ways to send"><RowsSkeleton rows={6} shape="tile" end={false}/></LoadingRegion>)}
      {step.at === 'ask' && <AskStep key={step.missing} form={form} missing={step.missing} client={client} onDone={value => void answer(step.place, step.missing, value)}/>}
      {step.at === 'write' && <>{problem ?? <WriteStep place={step.place} to={to} words={words} facts={facts} subject={subject} device={device} onWords={text => { setWords(text); onWords?.(text); }}/>}
        {note && <p className="fine-print">{note}</p>}</>}
      {step.at === 'pdf' && pdf && <ShareStep source={pdf} title={subject} share={share} checking={checking} message={message} onOpened={() => setStep({at: 'opened', place: 'share'})}
        copy={facts ? approved => copy(openingOf('copy', to, words, facts, subject, device)?.text ?? '', approved) : undefined}/>}
    </div>
  </Dialog>;
}
