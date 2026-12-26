import {useEffect, useRef, useState, type RefObject} from 'react';
import type {User} from '@supabase/supabase-js';
import {Dialog} from '../../components/ui/Dialog';
import {AppleStep} from './AppleStep';
import {EmailUs, RequestBadge, RequestProgress} from './RequestStatus';
import {isOpen, type PrivacyRecord, type PrivacyRequest} from './privacyRequestData';
import type {PrivacyActions} from './usePrivacyRequests';

const usesApple = ({app_metadata: {provider, providers}}: User) => provider === 'apple' || (Array.isArray(providers) && providers.includes('apple'));
type Actions = Pick<PrivacyActions, 'busy' | 'send' | 'cancel'>;

/** Asking for deletion, or where that request stands. Vayad never says an account is gone while it still exists. */
export function AccountDeletion({record, user, busy, send, cancel}: {record: PrivacyRecord; user: User} & Actions) {
  const {email} = user;
  const [confirming, setConfirming] = useState(false);
  const [changed, setChanged] = useState(false);
  const open = record.requests.find(request => request.kind === 'account_deletion' && isOpen(request));
  const act = async (work: Promise<void>) => {
    await work;
    setChanged(true);
    setConfirming(false);
  };

  return <>
    {open && <OpenDeletion key={open.id} request={open} email={email} busy={busy} focus={changed} onCancel={() => void act(cancel(open.id))}/>}
    {open && usesApple(user) && <AppleStep key={'apple-' + open.id} owner={user.id} request={open.id}/>}
    <section className="card panel-card" aria-label="About deleting your account">
      <WhatDeletionDoes/>
      {!open && record.available && <AskForDeletion busy={busy} focus={changed} onAsk={() => setConfirming(true)}/>}
      {!open && !record.available && <p>Requests are closed in the app right now. <EmailUs>Email us</EmailUs> and we will handle it there.</p>}
      <p className="fine-print"><a href="/delete-account">Everything about deletion</a></p>
    </section>
    <Dialog open={confirming} onClose={() => setConfirming(false)} busy={busy} title="Delete your account?" size="sm">
      <p>A person checks your request first, so nothing is deleted yet. You can cancel until they start. We aim to finish within 30 days{email ? <> and will email <strong>{email}</strong></> : ' and will email you'}.</p>
      <p>Reminders and recurring invoices pause now. You can’t get your records back after we delete them.</p>
      <div className="button-row stretch">
        <button type="button" className="button secondary" data-autofocus disabled={busy} onClick={() => setConfirming(false)}>Keep my account</button>
        <button type="button" className="button danger" disabled={busy} onClick={() => void act(send('account_deletion'))}>Request deletion</button>
      </div>
    </Dialog>
  </>;
}

/** What a person reads before they decide, also while their requests can't be read. */
export const WhatDeletionDoes = () => <>
  <h2>What we delete</h2>
  <p>Your sign-in, saved invoices, clients, recorded payments, designs, business details, connected mailboxes and follow-ups. We also remove Vayad’s access to your Google mailbox.</p>
  <h2>What stays, and why</h2>
  <p>Issued invoices and the records of a business you share, because the law or the other members need them. We take your name off its history where we can. We also keep that you asked and when we did it, without your name.</p>
  <h2>Before you ask</h2>
  <p>Save a copy of what you need. If you pay through the App Store or Google Play, cancel there. Deleting your account doesn’t stop a store subscription.</p>
</>;

function OpenDeletion({request, email, busy, focus, onCancel}: {request: PrivacyRequest; email: string | undefined; busy: boolean; focus: boolean; onCancel: () => void}) {
  const title = useRef<HTMLHeadingElement>(null);
  useFocusAfterDialog(title, focus);
  return <section className="card panel-card" aria-label="Your deletion request">
    <div className="request-head"><h2 ref={title} tabIndex={-1}>Your request</h2><RequestBadge request={request}/></div>
    <RequestProgress request={request} email={email}/>
    <p>Reminders and recurring invoices are paused. Everything else works until your account is deleted.</p>
    {request.status === 'received' && <div><button type="button" className="button secondary" disabled={busy} onClick={onCancel}>Cancel request</button></div>}
  </section>;
}

function AskForDeletion({busy, focus, onAsk}: {busy: boolean; focus: boolean; onAsk: () => void}) {
  const button = useRef<HTMLButtonElement>(null);
  useFocusAfterDialog(button, focus);
  return <div><button ref={button} type="button" className="button danger" disabled={busy} onClick={onAsk}>Request account deletion</button></div>;
}

/** The button that was pressed is gone after a change, so focus moves to what took its place, once the dialog is closed. */
function useFocusAfterDialog(target: RefObject<HTMLElement | null>, wanted: boolean) {
  const first = useRef(wanted);
  useEffect(() => {
    if (!first.current) return;
    const frame = requestAnimationFrame(() => target.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [target]);
}
