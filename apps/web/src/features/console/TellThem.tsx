import {formatDate} from '../../lib/format';
import type {PrivacyRequest} from './consoleData';

/** A start for the owner's own email. They check it, and add what the deletion command listed for this person. */
const letter = (request: PrivacyRequest) => `Hello,

Your Vayad account is deleted, as you asked on ${formatDate(request.received)}. Your drafts, clients and other records are deleted with it.

We keep the dates of your request, without your name. Issued invoices and the records of a business you shared can stay, because the law or the other members need them.

If you pay through the App Store or Google Play, please cancel there too.

NasrinAI`;

export function TellThem({request, address, busy, onTold}: {request: PrivacyRequest; address: string; busy: boolean; onTold: () => void}) {
  const link = `mailto:${encodeURIComponent(address)}?subject=${encodeURIComponent('Your Vayad account is deleted')}&body=${encodeURIComponent(letter(request))}`;
  return <div className="panel-stack">
    <p>The account is deleted. Write to them, and add what the command listed for them to do.</p>
    <a className="button primary" href={link}>Write the email</a>
    <p>After you’ve sent it, mark it here. That removes their address from Vayad. It goes after 90 days in any case.</p>
    <button type="button" className="button secondary" disabled={busy} onClick={onTold}>I’ve told them</button>
  </div>;
}
