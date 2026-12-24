import {useEffect, useState} from 'react';
import {CalendarClock, Clock, FilePen, Reply} from 'lucide-react';
import {Dialog} from '../../components/ui/Dialog';
import {EmptyState, Icon, type IconType} from '../../components/ui/primitives';
import {LoadingRegion, RowsSkeleton} from '../../components/ui/Skeletons';
import {usePreferences} from '../../lib/preferences';
import type {Route} from '../../lib/router';
import {GROUPS, type Notice} from './notices';
import type {Notices} from './useNotices';
import './notifications.css';

const ICON: Record<Notice['group'], IconType> = {'Overdue': Clock, 'Due soon': CalendarClock, 'Replies and follow-ups': Reply, 'On this device': FilePen};

export function NotificationsSheet({notices, paid, onOpen, onClose}: {notices: Notices; paid: boolean; onOpen: (route: Route) => void; onClose: () => void}) {
  const {status, items, more, seen, markSeen, reload} = notices;
  const [, setPreference] = usePreferences();
  // What was new when the sheet opened keeps its mark until it closes.
  const [before] = useState(seen);
  useEffect(markSeen, [markSeen]);
  useEffect(reload, [reload]);
  const go = (route: Route) => { onClose(); onOpen(route); };

  return <Dialog open onClose={onClose} title="Notifications" size="md">
    {status === 'error' && <div role="alert" className="notice-problem">
      <p>Vayad couldn’t check what’s overdue. Check your connection.</p>
      <button type="button" className="link-button" onClick={reload}>Try again</button>
    </div>}
    {status === 'loading' && <LoadingRegion label="Checking for notifications"><RowsSkeleton rows={3}/></LoadingRegion>}
    {status === 'off' && <EmptyState small level={3} title="Notifications are off"
      action={<button type="button" className="button secondary" onClick={() => setPreference('inAppAlerts', true)}>Turn on</button>}>
      Turn them on to see overdue and upcoming payments here.</EmptyState>}
    {status === 'ready' && items.length === 0 && <EmptyState small level={3} art="happy" title="You’re all caught up">
      {paid ? 'Overdue and upcoming payments show here.' : 'With Premium, overdue and upcoming payments show here.'}</EmptyState>}
    {GROUPS.map(group => ({group, rows: items.filter(item => item.group === group)})).filter(({rows}) => rows.length > 0).map(({group, rows}) =>
      <section key={group} aria-label={group}>
        <h3 className="result-group">{group}</h3>
        <ul className="rows">{rows.map(notice => <li key={notice.id} className="row-item">
          <button type="button" className="row" onClick={() => go(notice.route)}>
            <span className="row-icon"><Icon as={ICON[group]} size={18}/></span>
            <span className="row-main">
              <strong>{!notice.quiet && !before.has(notice.id) && <span className="notice-new"><span className="visually-hidden">New</span></span>}<bdi>{notice.title}</bdi></strong>
              <small>{notice.detail}</small>
            </span>
            {notice.amount && <span className="row-end"><strong className="notice-amount" dir="ltr">{notice.amount}</strong></span>}
          </button>
        </li>)}</ul>
      </section>)}
    {more > 0 && <button type="button" className="link-button notice-more" onClick={() => go({view: 'invoices'})}>{more} more in Invoices</button>}
  </Dialog>;
}
