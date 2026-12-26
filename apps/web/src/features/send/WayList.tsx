import {Fragment, type ReactNode} from 'react';
import {ChevronRight} from 'lucide-react';
import {Badge, Icon, type IconType} from '../../components/ui/primitives';
import {channelLabel} from '../automation/channels';
import {shownPhone} from '../clients/reach';
import {placeIcon, placeName, type Choice} from './apps';
import type {Channel, Reach} from './links';

const asks: Record<Channel, string> = {email: 'Add an email address', whatsapp: 'Add a number', messenger: 'Add a username', instagram: 'Add a username',
  viber: 'Add a number', telegram: 'Add a username', line: 'Add a number', sms: 'Add a number'};

/** A long address goes to the next line after a dot or before the @, not in the middle of a word. */
function Address({email}: {email: string}) {
  const parts = email.match(/@?[^.@]*\.?/g)?.filter(Boolean) ?? [email];
  return parts.map((part, i) => <Fragment key={i}>{i > 0 && <wbr/>}{part}</Fragment>);
}

/** What the person recognises the chat by. */
function chatWith(place: Channel, to: Reach): ReactNode {
  switch (place) {
    case 'email': return <Address email={to.email}/>;
    case 'messenger': return to.messenger;
    case 'instagram': return '@' + to.instagram;
    case 'telegram': return to.telegram ? '@' + to.telegram : shownPhone(to.phone);
    default: return shownPhone(to.phone);
  }
}

/** The apps in one list, the client's own choice first. Every row says how it reaches them. */
export function WayList({choices, to, preferred, withPdf, extra, onChoose}: {
  choices: readonly Choice[]; to: Reach; preferred: Channel | '';
  /** Vayad sends the email itself, with the invoice attached. */
  withPdf: boolean;
  extra: {place: 'share' | 'copy'; sub: string}; onChoose: (place: Channel | 'share' | 'copy') => void;
}) {
  return <ul className="card grouped send-ways">
    {choices.map(({place, way}) => <WayRow key={place} icon={placeIcon(place)} title={channelLabel(place)} onClick={() => onChoose(place)}
      sub={place === 'email' && withPdf ? 'With the PDF attached' : way === 'ask' ? asks[place] : way === 'pick' ? 'You choose the chat there' : chatWith(place, to)}
      badge={place === preferred ? 'Preferred' : undefined}/>)}
    <WayRow icon={placeIcon(extra.place)} title={placeName(extra.place)} sub={extra.sub} onClick={() => onChoose(extra.place)}/>
  </ul>;
}

function WayRow({icon, title, sub, badge, onClick}: {icon: IconType; title: string; sub: ReactNode; badge?: string | undefined; onClick: () => void}) {
  return <li><button type="button" className="grouped-row" onClick={onClick}>
    <span className="grouped-icon"><Icon as={icon} size={20}/></span>
    <span className="grouped-label"><span className="send-name">{title}{badge && <> <Badge>{badge}</Badge></>}</span> <small dir="auto">{sub}</small></span>
    <span className="send-end"><Icon as={ChevronRight} size={17}/></span>
  </button></li>;
}
