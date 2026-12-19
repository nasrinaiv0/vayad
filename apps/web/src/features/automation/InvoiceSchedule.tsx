import {usePlanRequest} from '../../lib/planRequest';
import {useEffect, useState} from 'react';
import {CalendarClock, ChevronDown} from 'lucide-react';
import {Badge, Icon} from '../../components/ui/primitives';
import {ApiError, isObject} from '../../lib/api';
import type {Draft} from '../../lib/draft';
import {displayLocale} from '../../lib/preferences';
import type {components} from '../../schema';
import './invoice-schedule.css';

type Preview = components['schemas']['SchedulePreview'];
type Timing = {issue: string; due: string; day: string; time: string; zone: string};
const localZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
const zones = Array.from(new Set([localZone, 'UTC', 'Asia/Manila', ...(
  Intl.supportedValuesOf?.('timeZone') ?? ['Asia/Singapore', 'Asia/Tokyo', 'Australia/Sydney', 'Europe/London', 'America/New_York', 'America/Los_Angeles']
)]));

function isPreview(value: unknown): value is Preview {
  if (!isObject(value) || typeof value.digest !== 'string' || !/^[a-f0-9]{64}$/.test(value.digest) ||
    !Array.isArray(value.occurrences) || value.occurrences.length !== 1) return false;
  const event: unknown = value.occurrences[0];
  return isObject(event) && event.step_index === 0 && typeof event.step_name === 'string' &&
    typeof event.note === 'string' && typeof event.utc === 'string' && typeof event.local === 'string' &&
    /(?:Z|\+00:00)$/.test(event.utc) && Number.isFinite(Date.parse(event.utc)) &&
    Date.parse(event.utc) === Date.parse(event.local);
}

/** The preview service needs only the timing, never a client, template or invoice payload. */
function PreviewTime({issue, due, day, time, zone}: Timing) {
  const request = usePlanRequest();
  const [result, setResult] = useState<Preview | 'error' | 'invalid' | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      const body: components['schemas']['SchedulePreviewRequest'] = {
        issue_date: issue, due_date: due, approved_at: new Date().toISOString(),
        rule: {
          name: 'Invoice email', timezone: zone,
          policy: {max_sends: 1, min_spacing_hours: 20, missed_run_grace_hours: 0, business_days_only: false,
            include_payment_link: false, include_owner_email: false, include_owner_phone: false, acknowledge_payment: false},
          steps: [{name: 'Invoice email', otherwise: 'send_invoice', schedule: {
            anchor: day === 'issue_date' ? 'issue_date' : 'due_date', offset_days: day === 'before_due' ? -3 : 0, local_time: time,
          }}],
        },
      };
      request('/api/v1/automation/preview', isPreview, controller.signal,body)
        .then(data => { if (!controller.signal.aborted) setResult(data); })
        .catch((error: unknown) => {
          if (!controller.signal.aborted) setResult(error instanceof ApiError && error.status === 422 ? 'invalid' : 'error');
        });
    }, 300);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [issue, due, day, time, zone, request]);

  if (result === null) return <>Checking the time…</>;
  if (result === 'invalid') return <>Check your invoice dates and time zone.</>;
  if (result === 'error') return <>Time preview unavailable. Reopen Email schedule to retry.</>;
  const event = result.occurrences[0]!;
  const instant = new Date(event.utc);
  return <>
    <time dateTime={event.utc}>{instant.toLocaleString(displayLocale(), {timeZone: zone, dateStyle: 'medium', timeStyle: 'short'})}</time>
    <span>{zone}</span>
    {event.note && <span>{event.note === 'shifted past DST gap' ? 'The clocks move forward, so the preview uses the next available time.'
      : event.note === 'ambiguous DST hour; first occurrence used' ? 'The clocks move back, so the preview uses the first occurrence.'
      : event.note}</span>}
    {instant.getTime() < Date.now() && <span className="time-passed">This time has passed.</span>}
  </>;
}

export function InvoiceSchedule({draft, due, templateName, onRecurring}: {
  draft: Draft; due: string; templateName: string; onRecurring?: (() => void) | undefined;
}) {
  const [open, setOpen] = useState(false);
  const [day, setDay] = useState('issue_date');
  const [time, setTime] = useState('09:00');
  const [zone, setZone] = useState(localZone);
  const issue = draft.issueDate;
  const recipient = draft.snapshot?.customer?.email.trim();
  const beforeIssue = day === 'before_due' && draft.termsDays < 3;
  return <details className="card invoice-schedule" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>
      <Icon as={CalendarClock} size={19}/>
      <span><strong>Email schedule</strong><Badge>Preview only</Badge></span>
      <Icon as={ChevronDown} size={17}/>
    </summary>
    {open && <div className="invoice-schedule-body">
      <p>{templateName}{recipient && <> · <bdi>{recipient}</bdi></>}</p>
      <div className="invoice-schedule-timing">
        <label className="field"><span className="field-label">Send on</span>
          <select value={day} onChange={event => setDay(event.target.value)}>
            <option value="issue_date">Issue date</option>
            <option value="before_due" disabled={draft.termsDays < 3}>3 days before due</option>
            <option value="due_date">Due date</option>
          </select>
        </label>
        <label className="field"><span className="field-label">Email time</span>
          <input type="time" required value={time} onChange={event => setTime(event.target.value)}/>
        </label>
      </div>
      <label className="field"><span className="field-label">Time zone</span>
        <select value={zone} onChange={event => setZone(event.target.value)}>
          {zones.map(value => <option key={value} value={value}>{value}</option>)}
        </select>
      </label>
      <div role="status" className="invoice-schedule-result">
        {!time ? 'Choose an email time.' : beforeIssue ? 'Choose a day on or after the issue date.' :
          <PreviewTime key={[issue, due, day, time, zone].join('|')} issue={issue} due={due} day={day} time={time} zone={zone}/>}
        <span>No email is queued or sent.</span>
      </div>
      {onRecurring
        ? <div className="invoice-schedule-recurring">
            <p className="field-hint">Recurring drafts use the last version saved to your workspace.</p>
            <button type="button" className="link-button" onClick={onRecurring}>Schedule recurring drafts</button>
          </div>
        : <p className="field-hint">Save the draft to your workspace to set up recurring copies.</p>}
    </div>}
  </details>;
}
