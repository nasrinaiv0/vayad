import {useState} from 'react';
import {Dialog} from '../../components/ui/Dialog';
import {t} from '../../lib/i18n';
import {choicesFor, openedWith, thisDevice, wayTo, type Place} from '../send/apps';
import type {Channel, Reach} from '../send/links';
import {WayList} from '../send/WayList';
import {openExternal} from '../share/handOver';
import '../send/send.css';
import {WAY_NAME, type Way} from './ways';

/** Sends a client their own page, in the app the person already uses with them. The client says yes there, or not. */
export function AskClient({client, business, way, link, to, preferred, onBack, onClose}: {
  client: string; business: string; way: Way; link: string; to: Reach; preferred: Channel | ''; onBack: () => void; onClose: () => void;
}) {
  const [device] = useState(thisDevice);
  const [said, setSaid] = useState('');
  const app = WAY_NAME[way];
  const text = client ? t('Hi {client}, would you like to get your invoice reminders from {business} by {app}? You can say yes or no here: {link}', {client, business, app, link})
    : t('Hi, would you like to get your invoice reminders from {business} by {app}? You can say yes or no here: {link}', {business, app, link});
  const share = typeof navigator.share === 'function';

  async function send(place: Place) {
    const found = wayTo(place, to, {text, short: text, subject: t('Invoice reminders from {business}', {business})}, device);
    if (!('opening' in found)) return;
    const {opening} = found;
    try {
      if (place === 'share') await navigator.share({text});
      else if (place === 'copy' || opening.paste) await navigator.clipboard.writeText(opening.text);
      if (opening.href) openExternal(opening.href);
      setSaid(openedWith(place));
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) setSaid(t('That didn’t work here. Select the message above and copy it yourself.'));
    }
  }
  return <Dialog open size="sm" title={client ? t('Ask {client}', {client}) : t('Ask your client')} onBack={onBack} onClose={onClose}
    description={t('Send this link once. Nothing goes out by itself until your client says yes.')}>
    <div className="sheet-content">
      <p className="auto-text" dir="auto">{text}</p>
      <WayList choices={choicesFor(to, preferred, device).filter(choice => choice.way !== 'ask')} to={to} preferred={preferred} withPdf={false}
        extra={share ? {place: 'share', sub: t('Any app on this device')} : {place: 'copy', sub: t('Paste it in any app')}} onChoose={place => void send(place)}/>
      <p role="status" className="field-hint">{said}</p>
    </div>
  </Dialog>;
}
