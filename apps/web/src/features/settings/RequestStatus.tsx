import {Badge} from '../../components/ui/primitives';
import {formatDate, localToday} from '../../lib/format';
import {PRIVACY_EMAIL, REQUEST_STATES, isOpen, type PrivacyRequest} from './privacyRequestData';

/** The day in the person's own time zone. */
export const receivedOn = (request: PrivacyRequest) => formatDate(localToday(new Date(request.created_at)));
const isLate = (request: PrivacyRequest) => localToday() > request.due_on;

export function RequestBadge({request}: {request: PrivacyRequest}) {
  if (isOpen(request) && request.on_hold) return <Badge tone="warning">On hold</Badge>;
  return <Badge tone={isOpen(request) ? 'accent' : 'neutral'}>{REQUEST_STATES[request.status]}</Badge>;
}

export function EmailUs({children}: {children: string}) {
  return <a href={`mailto:${PRIVACY_EMAIL}?subject=${encodeURIComponent('Vayad privacy request')}`}>{children}</a>;
}

/** Where an open request stands, when it should be done and how to stop it. */
export function RequestProgress({request, email}: {request: PrivacyRequest; email: string | undefined}) {
  return <>
    <p>We received it on {receivedOn(request)}. {isLate(request) ? `We wanted to finish by ${formatDate(request.due_on)}, and it is taking longer.`
      : `We aim to finish by ${formatDate(request.due_on)}.`} {email ? <>We will email <strong>{email}</strong> when it is done.</> : 'We will email you when it is done.'}</p>
    {request.on_hold && <p>It is on hold, so we can’t finish it yet. That happens when we must check who you are, when a dispute or a legal duty is open, or when a shared business needs another owner. We will email you the reason.</p>}
    {request.status === 'in_review' ? <p>A person is working on it. To change or stop it now, <EmailUs>email us</EmailUs>.</p>
      : <p>A person looks at it first. You can cancel it until they start.</p>}
    {isLate(request) && request.status === 'received' && <p><EmailUs>Ask us why it is late</EmailUs></p>}
  </>;
}
