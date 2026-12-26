import {SectionHeader} from '../../components/ui/primitives';
import type {Route} from '../../lib/router';
import {NoticeRow} from '../notifications/NoticeRow';
import type {Notices} from '../notifications/useNotices';

const SHOWN = 3;

/** Late and nearly due payments, from the same list and the same switches as the bell. Nothing to do shows nothing. */
export function Attention({notices, onOpen, onAll}: {notices: Notices; onOpen: (route: Route) => void; onAll: () => void}) {
  const owed = notices.items.filter(notice => notice.group === 'Overdue' || notice.group === 'Due soon');
  if (owed.length === 0) return null;
  return <section className="card list-card" aria-labelledby="attention-title">
    <SectionHeader id="attention-title" title="Needs attention" action={owed.length + notices.more > SHOWN &&
      <button type="button" className="link-button" onClick={onAll}>See all</button>}/>
    <ul className="rows">{owed.slice(0, SHOWN).map(notice => <li key={notice.id} className="row-item"><NoticeRow notice={notice} onOpen={onOpen}/></li>)}</ul>
  </section>;
}
