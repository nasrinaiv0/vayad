import {SectionHeader} from '../../components/ui/primitives';
import {localToday} from '../../lib/format';
import type {Route} from '../../lib/router';
import {readyMessages} from '../send/ready';
import {ReadyList} from '../send/ReadyList';
import type {Plans} from '../send/usePlans';

/** The reminders that are ready today. Nothing to send shows nothing. */
export function ReadyToSend({owner, plans, onOpen}: {owner: string; plans: Plans; onOpen: (route: Route) => void}) {
  const ready = plans.status === 'ready' ? readyMessages(plans.plans, localToday()) : [];
  if (!ready.length) return null;
  return <section className="card list-card" aria-labelledby="ready-title">
    <SectionHeader id="ready-title" title="Ready to send"/>
    <ReadyList owner={owner} ready={ready} onOpen={onOpen}/>
  </section>;
}
