import {lazy, Suspense, useState} from 'react';
import {Mail, MessageCircle, MessageSquareText, Share2} from 'lucide-react';
import {Dialog} from '../../components/ui/Dialog';
import type {IconType} from '../../components/ui/primitives';
import type {Draft} from '../../lib/draft';
import {navigate} from '../../lib/router';
import type {SnapshotFields} from '../../lib/snapshotFields';
import {useWorkspaceData} from '../../lib/workspace';
import type {SendNumber} from '../invoices/useDraftEmail';
import {LinkRow} from '../settings/SettingsParts';
import {wayToSend, type Channel, type Device} from './links';

const EmailDialog = lazy(() => import('../invoices/EmailDialog').then(m => ({default: m.EmailDialog})));

export interface SendSheetProps {
  draft: Draft; fields: SnapshotFields; number: SendNumber;
  /** Throws when the invoice changed since this sheet opened. */
  assertDocument: () => void; onClose: () => void; onSent: () => void;
}
const WAYS: ReadonlyArray<{channel: Channel; name: string; icon: IconType}> = [
  {channel: 'whatsapp', name: 'WhatsApp', icon: MessageCircle}, {channel: 'sms', name: 'Text message', icon: MessageSquareText},
];
const device = (): Device => /iPhone|iPad/.test(navigator.userAgent) ? 'iphone' : /Android/.test(navigator.userAgent) ? 'android' : 'computer';

/** Where the invoice goes. Vayad opens the app with the words ready, and the person presses send there. */
export function SendSheet({draft, fields, number, assertDocument, onClose, onSent}: SendSheetProps) {
  const {capabilities} = useWorkspaceData();
  const [step, setStep] = useState<{name: 'choose'} | {name: 'email'} | {name: 'opened'; app: string}>({name: 'choose'});
  const byEmail = capabilities?.invoice_email_configured === true || capabilities?.mailboxes_configured === true;
  const to = {email: fields.customer?.email ?? '', phone: (fields.customer?.phone ?? '').replace(/[^+\d]/g, ''), messenger: '', instagram: '', telegram: ''};
  const label = fields.draft_number || 'your invoice';
  const text = `Hello${fields.customer?.name ? ' ' + fields.customer.name : ''},\n\nHere is ${label}.\n\nThank you.`;
  const open = (channel: Channel, app: string) => {
    assertDocument();
    const way = wayToSend(channel, to, {text, short: text, subject: label}, device());
    if (!('opening' in way)) return;
    window.open(way.opening.href, '_blank', 'noopener');
    setStep({name: 'opened', app});
  };

  if (step.name === 'email') return <Suspense fallback={null}><EmailDialog draft={draft} fields={fields} number={number} assertDocument={assertDocument}
    onClose={() => setStep({name: 'choose'})} onSent={onSent} onConnect={() => { onClose(); navigate({view: 'settings', section: 'connected'}); }}/></Suspense>;
  if (step.name === 'opened') return <Dialog open size="sm" onClose={onClose} onBack={() => setStep({name: 'choose'})} title="Did you send it?"
    description={`Opened in ${step.app}. Vayad can’t see what happens there.`}
    footer={<div className="button-row stretch"><button type="button" className="button secondary" onClick={onClose}>Not yet</button>
      <button type="button" className="button primary" data-autofocus onClick={onSent}>Yes, sent</button></div>}><></></Dialog>;
  return <Dialog open size="sm" onClose={onClose} title="Send" description="How do you want to send it?">
    <ul className="card grouped">
      <LinkRow icon={Mail} title="Email" sub={to.email || 'With the PDF attached'} onClick={() => { if (byEmail) setStep({name: 'email'}); else open('email', 'your mail app'); }}/>
      {WAYS.filter(way => way.channel !== 'sms' || device() !== 'computer').map(({channel, name, icon}) =>
        <LinkRow key={channel} icon={icon} title={name} sub={to.phone || 'Choose the chat there'} onClick={() => open(channel, name)}/>)}
      {typeof navigator.share === 'function' && <LinkRow icon={Share2} title="Another app" onClick={() => {
        assertDocument();
        void navigator.share({title: label, text}).then(() => setStep({name: 'opened', app: 'another app'}), () => undefined);
      }}/>}
    </ul>
  </Dialog>;
}
