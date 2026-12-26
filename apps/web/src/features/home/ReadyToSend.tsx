import {lazy, Suspense} from 'react';
import {ErrorState, SectionHeader} from '../../components/ui/primitives';
import {LoadingRegion, RowsSkeleton} from '../../components/ui/Skeletons';
import {localToday} from '../../lib/format';
import type {Route} from '../../lib/router';
import {readyMessages} from '../send/ready';
import {usePlans, type Plans} from '../send/usePlans';

// Most days nothing is ready, so Home opens without it.
const ReadyList = lazy(() => import('../send/ReadyList').then(m => ({default: m.ReadyList})));

/** The reminders that are ready today. Nothing to send shows nothing, and a failed check says so. */
export function ReadyToSend({owner, plans, onOpen}: {owner: string; plans: Plans; onOpen: (route: Route) => void}) {
  const ready = plans.status === 'ready' ? readyMessages(plans.plans, localToday()) : [];
  const {reload} = usePlans(owner);
  if (plans.status !== 'error' && !ready.length) return null;
  return <section className="card list-card" aria-labelledby="ready-title">
    <SectionHeader id="ready-title" title="Ready to send"/>
    {plans.status === 'error' ? <ErrorState message="Your reminders couldn’t be loaded." onRetry={() => void reload().catch(() => { /* it still says so */ })}/> : <Suspense fallback={<LoadingRegion label="Loading what is ready"><RowsSkeleton rows={ready.length}/></LoadingRegion>}><ReadyList owner={owner} ready={ready} onOpen={onOpen}/></Suspense>}
  </section>;
}
