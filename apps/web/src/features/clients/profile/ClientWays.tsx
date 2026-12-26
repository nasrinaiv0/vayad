import {useState} from 'react';
import {Icon} from '../../../components/ui/primitives';
import {channelLabel} from '../../automation/channels';
import {placeIcon, thisDevice} from '../../send/apps';
import type {Channel, Device} from '../../send/links';
import type {ClientCard} from '../contacts';

/** Opens an empty chat. Nothing is written or sent. Viber and LINE only let the person pick a chat there, so they are left out. */
function chatLink(app: Channel, client: ClientCard, device: Device): string {
  const digits = client.phone.slice(1);
  switch (app) {
    case 'email': return client.email && 'mailto:' + encodeURIComponent(client.email).replace(/%40/g, '@');
    case 'sms': return client.phone && device !== 'computer' ? 'sms:' + client.phone : '';
    case 'whatsapp': return digits && 'https://wa.me/' + digits;
    case 'messenger': return client.messenger && 'https://m.me/' + client.messenger;
    case 'instagram': return client.instagram && (device === 'computer' ? `https://www.instagram.com/${client.instagram}/` : 'https://ig.me/m/' + client.instagram);
    case 'telegram': return client.telegram && 'https://t.me/' + client.telegram;
    case 'viber': case 'line': return '';
  }
}
const APPS: readonly Channel[] = ['email', 'whatsapp', 'sms', 'messenger', 'instagram', 'telegram'];

/** The ways to reach this client, the one they like best first. */
export function ClientWays({client}: {client: ClientCard}) {
  const [device] = useState(thisDevice);
  const ways = APPS.flatMap(app => { const href = chatLink(app, client, device); return href ? [{app, href}] : []; })
    .sort((a, b) => Number(b.app === client.channel) - Number(a.app === client.channel));
  if (!ways.length) return null;
  return <ul className="client-ways" aria-label={`Ways to reach ${client.name}`}>{ways.map(({app, href}) => <li key={app}>
    <a href={href} {...(href.startsWith('https:') ? {target: '_blank', rel: 'noopener noreferrer'} : {})}>
      <span><Icon as={placeIcon(app)} size={20}/></span>{channelLabel(app)}</a></li>)}</ul>;
}
