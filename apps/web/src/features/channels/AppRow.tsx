import {ChevronRight} from 'lucide-react';
import {Badge, Icon} from '../../components/ui/primitives';
import {t} from '../../lib/i18n';
import {placeIcon} from '../send/apps';
import type {ConnectedApp} from './messageApps';
import {WAY_NAME, type Way} from './ways';

const ABOUT: Record<Way, string> = {telegram: t('Free, with your own bot'), whatsapp: t('With your business number'), line: t('With your LINE Official Account'), sms: t('With your own sender name')};

/** One app: what it needs, or the account that is connected. An app that is switched off says so and opens nothing. */
export function AppRow({way, possible, account, onOpen}: {way: Way; possible: boolean; account: ConnectedApp | null; onOpen: () => void}) {
  const icon = <span className="grouped-icon"><Icon as={placeIcon(way)} size={20}/></span>;
  if (!possible && !account) return <li className="grouped-row muted">{icon}<span className="grouped-label">{WAY_NAME[way]}<small>{ABOUT[way]}</small></span><Badge>{t('Not available yet')}</Badge></li>;
  return <li className="grouped-row-wrap"><button type="button" className="grouped-row" aria-haspopup="dialog" onClick={onOpen}>{icon}
    <span className="grouped-label"><span>{WAY_NAME[way]}</span> <small dir="auto">{account ? account.name : ABOUT[way]}</small></span>
    <span className="send-for-me-end">{account && <Badge tone={account.state === 'ready' ? 'positive' : 'warning'}>{account.state === 'ready' ? t('Connected') : account.state === 'waiting' ? t('One more step') : t('Connect again')}</Badge>}
      <Icon as={ChevronRight} size={17}/></span>
  </button></li>;
}
