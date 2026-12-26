import {useState, type ReactNode} from 'react';
import type {User} from '@supabase/supabase-js';
import {PageHeader} from '../../components/ui/primitives';
import {ListSkeleton} from '../../components/ui/Skeletons';
import {useDraft, type Draft} from '../../lib/draft';
import {useProfile} from '../../lib/profile';
import type {Route} from '../../lib/router';
import type {Capabilities} from '../../lib/workspace';
import {useSavedDrafts, type SavedDraft} from '../account/privateWorkspace';
import type {Notices} from '../notifications/useNotices';
import {usePlans} from '../send/usePlans';
import {Attention} from './Attention';
import {DraftSummary} from './DraftSummary';
import {ReadyToSend} from './ReadyToSend';
import {RecentDrafts} from './RecentDrafts';
import {FROM_CLIENT, FROM_DESIGN, SET_UP, Shortcuts} from './Shortcuts';
import {StartCard} from './StartCard';
import {useDraftTotals, type Period} from './useDraftTotals';

export interface PersonalActions {
  onSignIn: () => void;
  onOpen: (route: Route) => void;
  onOpenSaved: (draft: SavedDraft, complete: Draft | null) => void;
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
  const [refresh, setRefresh] = useState(0);
  const [period, setPeriod] = useState<Period>('30d');
  const saved = useSavedDrafts(user, refresh, complete, 1, 'active');
  const {plans} = usePlans(complete ? user.id : null);
  const {totals, retry} = useDraftTotals(summarised ? user.id : null, period);
  // The cards appear together, so nothing moves while a slower answer arrives. After that each one loads by itself.
  const waiting = notices.status === 'loading' || plans.status === 'loading' || profile.status === 'loading' || saved.status === 'loading' || saved.status === 'idle' || (summarised && totals.status === 'loading');
  const [shows, setShows] = useState<'nothing yet' | 'start' | 'work'>('nothing yet');
  if (shows === 'nothing yet' && !waiting) {
    const empty = saved.status === 'ready' && !saved.hasMore && saved.rows.length === 0 && (totals.status !== 'ready' || totals.summary.currencies.length === 0);
    setShows(empty && (!summarised || totals.status === 'ready') ? 'start' : 'work');
  }
  const start = shows === 'start' && !dirty;
  return <section className="home">
    <PageHeader title="Home" action={start ? undefined : newButton}/>
    {resume}
    {shows === 'nothing yet' ? <ListSkeleton label="Loading your overview" rows={4} shape="tile"/> : <div className="home-cards">
      <ReadyToSend owner={user.id} plans={plans} onOpen={onOpen}/>
      <Attention notices={notices} onOpen={onOpen} onAll={onNotices}/>
      {start && <StartCard action={newButton}>Add a client and what you did, then check the total and share it. Drafts you save stay in your private workspace.</StartCard>}
      {shows === 'work' && summarised && <DraftSummary period={period} totals={totals} onPeriod={setPeriod} onRetry={retry} onSignIn={onSignIn}/>}
      {shows === 'work' && <RecentDrafts owner={user.id} saved={saved} complete={complete} onRetry={() => setRefresh(n => n + 1)}
        onAll={() => onOpen({view: 'invoices'})} onOpenSaved={onOpenSaved}/>}
      <Shortcuts title={start ? 'Get started' : 'Shortcuts'} onOpen={onOpen}
        items={[...(profile.status === 'ready' && !profile.profile ? [SET_UP] : []), FROM_CLIENT, FROM_DESIGN]}/>
    </div>}
  </section>;
}
