import {useEffect, useState} from 'react';
import {Settings2} from 'lucide-react';
import {BarAction} from '../../components/ui/PageBar';
import {EmptyState, Icon, PageHeader, SectionHeader} from '../../components/ui/primitives';
import {ListSkeleton} from '../../components/ui/Skeletons';
import {usePreferences} from '../../lib/preferences';
import type {Route} from '../../lib/router';
import {ReadyList} from '../send/ReadyList';
import {NoticeRow} from './NoticeRow';
import {GROUPS} from './notices';
import type {Notices} from './useNotices';
import './notifications.css';

/** Everything behind the bell, on a page of its own (owner direction, 26 December 2026: no pop-up). */
export function NotificationsPage({notices, paid, onOpen}: {notices: Notices; paid: boolean; onOpen: (route: Route) => void}) {
  const {status, items, ready, unchecked, more, seen, markSeen, reload} = notices;
  const [, setPreference] = usePreferences();
  // What was new on arrival keeps its mark until the person leaves the page.
  const [before] = useState(seen);
  useEffect(markSeen, [markSeen]);
  useEffect(reload, [reload]);
  const groups = GROUPS.map(group => ({group, rows: items.filter(item => item.group === group)})).filter(({rows}) => rows.length > 0);

  return <section className="notices" aria-label="Notifications">
    {paid && <BarAction><button type="button" className="icon-button" aria-label="Notification settings" title="Notification settings"
      onClick={() => onOpen({view: 'settings', section: 'notifications'})}><Icon as={Settings2} size={20}/></button></BarAction>}
    <PageHeader title="Notifications"/>
    {status === 'error' && <div role="alert" className="card notice-problem">
      <p>Vayad couldn’t check what’s overdue. Check your connection.</p>
      <button type="button" className="button secondary" onClick={reload}>Try again</button>
    </div>}
    {status === 'ready' && unchecked && <div role="alert" className="card notice-problem">
      <p>Vayad couldn’t check which reminders are ready. Check your connection.</p>
      <button type="button" className="button secondary" onClick={reload}>Try again</button>
    </div>}
    {status === 'loading' && <ListSkeleton label="Checking for notifications" rows={4} shape="tile"/>}
    {status === 'off' && <EmptyState level={2} title="Notifications are off"
      action={<button type="button" className="button secondary" onClick={() => setPreference('inAppAlerts', true)}>Turn on</button>}>
      Turn them on to see overdue and upcoming payments here.</EmptyState>}
    {status === 'ready' && items.length === 0 && !unchecked && <EmptyState level={2} art="happy" title="You’re all caught up">
      {paid ? 'Overdue and upcoming payments show here.' : 'With Premium, overdue and upcoming payments show here.'}</EmptyState>}
    {groups.map(({group, rows}) => <section key={group} className="card list-card" aria-label={group}>
      <SectionHeader title={group}/>
      {group === 'Ready to send' && ready ? <ReadyList owner={ready.owner} ready={ready.messages} onOpen={onOpen}/> : <ul className="rows">{rows.map(notice => <li key={notice.id} className="row-item">
        <NoticeRow notice={notice} fresh={!notice.quiet && !before.has(notice.id)} onOpen={onOpen}/>
      </li>)}</ul>}
    </section>)}
    {more > 0 && <button type="button" className="link-button notice-more" onClick={() => onOpen({view: 'invoices'})}>{more} more in Invoices</button>}
  </section>;
}
