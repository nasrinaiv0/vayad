import {useState} from 'react';
import {ChevronRight, Send} from 'lucide-react';
import {Badge, Icon} from '../../components/ui/primitives';
import {t} from '../../lib/i18n';
import type {MessagePlan} from '../send/plans';
import {SendForMeSheet} from './SendForMeSheet';
import './channels.css';

/** Whether Vayad sends this plan's reminders by itself. The tap opens every text first; the switch is in there. */
export function SendForMe({owner, plan, title, onChanged}: {owner: string; plan: MessagePlan; title?: string; onChanged: () => void}) {
  const [open, setOpen] = useState(false);
  const on = plan.steps.some(({automatic}) => automatic === true);
  return <>
    <button type="button" className="grouped-row" aria-haspopup="dialog" onClick={() => setOpen(true)}>
      <span className="grouped-icon"><Icon as={Send} size={19}/></span>
      <span className="grouped-label"><span>{title ?? t('Send for me')}</span> <small>{on ? t('Vayad sends these reminders') : t('You send these reminders')}</small></span>
      <span className="send-for-me-end">{on && <Badge tone="positive">{t('On')}</Badge>}<Icon as={ChevronRight} size={17}/></span>
    </button>
    {open && <SendForMeSheet owner={owner} plan={plan} onClose={() => setOpen(false)} onChanged={onChanged}/>}
  </>;
}
