import {CalendarClock, Clock, FilePen, Reply, Send} from 'lucide-react';
import {Icon, type IconType} from '../../components/ui/primitives';
import {longAmount} from '../../lib/format';
import type {Route} from '../../lib/router';
import type {Notice} from './notices';
import './notifications.css';

const ICON: Record<Notice['group'], IconType> = {'Ready to send': Send, 'Overdue': Clock, 'Due soon': CalendarClock, 'Replies and follow-ups': Reply, 'On this device': FilePen};

/** One thing to look at. `fresh` marks it as new since the bell was last opened. */
export function NoticeRow({notice, fresh = false, onOpen}: {notice: Notice; fresh?: boolean; onOpen: (route: Route) => void}) {
  return <button type="button" className="row" data-long={longAmount(notice.amount)} onClick={() => onOpen(notice.route)}>
    <span className="row-icon"><Icon as={ICON[notice.group]} size={18}/></span>
    <span className="row-main">
      <strong>{fresh && <span className="notice-new"><span className="visually-hidden">New</span></span>}<bdi>{notice.title}</bdi></strong>
      <small>{notice.detail}</small>
    </span>
    {notice.amount && <span className="row-end"><strong className="notice-amount" dir="ltr">{notice.amount}</strong></span>}
  </button>;
}
