import {ReleaseNotice} from './ReleaseNotice';
import {useState, type ReactNode} from 'react';
import type {User} from '@supabase/supabase-js';
import {PageHeader} from '../../components/ui/primitives';
import {ListSkeleton} from '../../components/ui/Skeletons';
import {useDraft, type Draft} from '../../lib/draft';
import {useProfile} from '../../lib/profile';
import type {Route} from '../../lib/router';
import type {Capabilities} from '../../lib/workspace';
import {useInvoices} from '../invoices/useInvoices';
import type {Notices} from '../notifications/useNotices';
import {usePlans} from '../send/usePlans';
import {Attention} from './Attention';
import {MoneyCard} from './MoneyCard';
import {ReadyToSend} from './ReadyToSend';
import {RecentInvoices} from './RecentInvoices';
import {FROM_CLIENT, FROM_DESIGN, SET_UP, Shortcuts} from './Shortcuts';
import {StartCard} from './StartCard';
import {useMoney, type Period} from './useMoney';

export interface PersonalActions {
  onSignIn: () => void;
  onOpen: (route: Route) => void;
  onOpenSaved: (draft: Draft) => void;
  onNotices: () => void;
}

/** A subscriber's own Home: what to continue, what is owed, what was saved, then the shortcuts. */
export function PersonalHome({user, capabilities, notices, resume, newButton, onSignIn, onOpen, onOpenSaved, onNotices}: PersonalActions & {
  user: User; capabilities: Capabilities; notices: Notices; resume: ReactNode; newButton: ReactNode;
}) {
  const {dirty} = useDraft();
  const {state: profile} = useProfile();
  const complete = capabilities.complete_drafts_configured === true;
  const summarised = capabilities.personal_summary_configured === true;
  const [period, setPeriod] = useState<Period>('30d');
  const saved = useInvoices(complete ? user.id : null, {view: 'all'});
  const {plans} = usePlans(complete ? user.id : null);
  const money = useMoney(summarised ? user.id : null, period);
  const {owed, invoiced} = money;
  // The cards appear together, so nothing moves while a slower answer arrives. After that each one loads by itself.
  const waiting = notices.status === 'loading' || plans.status === 'loading' || profile.status === 'loading' || (complete && !saved.read && !saved.failed) || (summarised && (owed.status === 'loading' || invoiced.status === 'loading'));
  const [shows, setShows] = useState<'nothing yet' | 'start' | 'work'>('nothing yet');
  if (shows === 'nothing yet' && !waiting) {
    const empty = (!complete || saved.read?.rows.length === 0) && (!summarised || (invoiced.status === 'ready' && invoiced.data.currencies.length === 0));
    setShows(empty ? 'start' : 'work');
  }
  const start = shows === 'start' && !dirty;
  return <section className="home">
    <PageHeader title="Home" action={start ? undefined : newButton}/>
    <ReleaseNotice key={user.id} owner={user.id}/>
    {resume}
    {shows === 'nothing yet' ? <ListSkeleton label="Loading your overview" rows={4} shape="tile"/> : <div className="home-cards">
      <ReadyToSend owner={user.id} plans={plans} onOpen={onOpen}/>
      <Attention notices={notices} onOpen={onOpen} onAll={onNotices}/>
      {start && <StartCard action={newButton}>Add a client and what you did, then check the total and share it. Every invoice you save waits for you on all your devices.</StartCard>}
      {shows === 'work' && summarised && <MoneyCard period={period} money={money} onPeriod={setPeriod} onOpen={onOpen} onSignIn={onSignIn}/>}
      {shows === 'work' && complete && <RecentInvoices owner={user.id} list={saved} onAll={() => onOpen({view: 'invoices'})} onOpenSaved={onOpenSaved}/>}
      <Shortcuts title={start ? 'Get started' : 'Shortcuts'} onOpen={onOpen}
        items={[...(profile.status === 'ready' && !profile.profile ? [SET_UP] : []), FROM_CLIENT, FROM_DESIGN]}/>
    </div>}
  </section>;
}
