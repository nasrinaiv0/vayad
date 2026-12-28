import {EmptyState} from '../../components/ui/primitives';
import {formatDate, formatInstant} from '../../lib/format';
import {AI_NAMES, HOLD_REASONS, REQUEST_KINDS, REQUEST_STATUS, type AiFeature, type HistoryEntry} from './consoleData';

const has = <T extends object>(names: T, key: string): key is keyof T & string => Object.hasOwn(names, key);
const feature = (name: string) => has(AI_NAMES, name) ? AI_NAMES[name satisfies AiFeature] : 'An AI feature';

/** What happened, in words. An unknown action is shown as it was recorded rather than hidden. */
export function describe({action, detail}: HistoryEntry): string {
  switch (action) {
    case 'notice_published': return 'Notice published · '+detail;
    case 'notice_removed': return 'Notice withdrawn · '+detail;
    case 'access_given': return 'Premium added, until ' + formatDate(detail);
    case 'access_ended': return 'Premium ended early. It ran until ' + formatDate(detail);
    case 'ai_on': return feature(detail) + ' turned on';
    case 'ai_off': return feature(detail) + ' turned off';
    case 'request_moved': {
      const [kind = '', status = ''] = detail.split(' ');
      return has(REQUEST_KINDS, kind) && has(REQUEST_STATUS, status) ? `${REQUEST_KINDS[kind]}: ${REQUEST_STATUS[status].toLowerCase()}` : detail;
    }
    case 'request_held': {
      const [kind = '', reason = ''] = detail.split(' ');
      return has(REQUEST_KINDS, kind) && has(HOLD_REASONS, reason) ? `${REQUEST_KINDS[kind]}: on hold, ${HOLD_REASONS[reason].toLowerCase()}` : detail;
    }
    case 'hold_released': return has(REQUEST_KINDS, detail) ? REQUEST_KINDS[detail] + ': hold released' : detail;
    case 'account_deleted': return 'An account was deleted';
    case 'person_told': return 'The person was told, and their address was removed';
    default: return `${action}: ${detail}`;
  }
}

export function ConsoleHistory({entries}: {entries: HistoryEntry[]}) {
  const {timeZone} = Intl.DateTimeFormat().resolvedOptions();
  if (!entries.length) return <EmptyState title="No changes yet">Every change made in this console is listed here.</EmptyState>;
  return <section aria-label="History"><ul className="card grouped">{entries.map(entry => <li key={entry.id} className="grouped-row">
    <span className="grouped-label">{describe(entry)}{entry.email && <small className="console-email">{entry.email}</small>}</span>
    <time className="console-time" dateTime={entry.at}>{formatInstant(entry.at, timeZone)}</time>
  </li>)}</ul></section>;
}
