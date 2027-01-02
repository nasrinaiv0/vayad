import {useState} from 'react';
import type {User} from '@supabase/supabase-js';
import {SignInPrompt} from '../../components/ui/SignInPrompt';
import {PanelSkeleton} from '../../components/ui/Skeletons';
import {ErrorState} from '../../components/ui/primitives';
import {workspace} from '../../utils/supabase/client';
import {signOut} from '../account/privateWorkspace';
import {AccountDeletion, WhatDeletionDoes} from './AccountDeletion';
import {AskUs} from './AskUs';
import {EmailUs} from './RequestStatus';
import {usePrivacyRequests} from './usePrivacyRequests';
import './privacyRequests.css';

export function DeletionPage({user}: {user: User}) {
  const [failed, setFailed] = useState(false);
  const logout = async () => {
    if (!await signOut(user.id).catch(() => false)) setFailed(true);
  };
  return <main className="content full-screen">
    <div className="deletion-review panel-stack">
      <h1>Delete account</h1>
      <p>Signed in as <strong>{user.email}</strong></p>
      <PrivacyRequests user={user} deletionOnly onSignIn={() => void logout()}/>
      <a className="button secondary" href="/delete-account">Back to deletion details</a>
      <p className="fine-print">Logging out removes this account’s open invoice, contacts and business details from this device. Save a copy first.</p>
      <button type="button" className="button ghost" onClick={() => void logout()}>Log out</button>
      {failed && <p role="alert">We couldn’t log you out. Check your connection and try again.</p>}
    </div>
  </main>;
}

export function PrivacyRequests({user, deletionOnly = false, onSignIn}: {
  user: User | null; deletionOnly?: boolean; onSignIn: () => void;
}) {
  if (user && workspace) return <Requests key={user.id} user={user} deletionOnly={deletionOnly}/>;
  return deletionOnly
    ? <SignInPrompt title="Sign in to delete your account" onSignIn={onSignIn} available={workspace !== null}>
      A person checks each request. Nothing is deleted until then, and you can cancel before they start.</SignInPrompt>
    : <SignInPrompt title="Sign in to ask about your data" onSignIn={onSignIn} available={workspace !== null}>
      Ask for a copy, a correction or removal, and see how far each request is.</SignInPrompt>;
}

function Requests({user, deletionOnly}: {user: User; deletionOnly: boolean}) {
  const {state, busy, message, retry, send, cancel} = usePrivacyRequests(user.id);
  if (state.status === 'loading') return <PanelSkeleton label="Checking your requests" rows={3}/>;
  if (state.status === 'failed') return <div className="panel-stack">
    {deletionOnly && <section className="card panel-card" aria-label="About deleting your account"><WhatDeletionDoes/></section>}
    <ErrorState message="We couldn’t check your requests. Nothing has changed." onRetry={retry}/>
    <p className="fine-print">You can also <EmailUs>email us</EmailUs>.</p>
  </div>;
  const {record} = state;
  const actions = {record, busy, send, cancel};
  return <div className="privacy-requests panel-stack">
    <p role="status" className="request-message">{message}</p>
    {deletionOnly ? <AccountDeletion user={user} {...actions}/> : <AskUs email={user.email} {...actions}/>}
    {!deletionOnly && !record.available && <p className="card panel-card">Requests are closed in the app right now. <EmailUs>Email us</EmailUs> and we will handle it there.</p>}
  </div>;
}
