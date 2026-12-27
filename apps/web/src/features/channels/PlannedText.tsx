import {Badge} from '../../components/ui/primitives';
import {t} from '../../lib/i18n';
import {formatDate, localToday} from '../../lib/format';
import {channelLabel} from '../automation/channels';
import type {PlannedSend} from './messageApps';
import {WAY_NAME} from './ways';
import {resultText, whyYou} from './whyYou';

/** One reminder: its day and app, who sends it or what happened, and the exact text. */
export function PlannedText({message, client, on}: {message: PlannedSend; client: string; on: boolean}) {
  const app = message.channel === 'sms' ? WAY_NAME.sms : channelLabel(message.channel), {result, why} = message;
  const said = result ? resultText(result, message.channel, app, formatDate(localToday(new Date(message.result_at ?? message.send_on)), 'short'))
    : !message.open ? t('Already sent or skipped') : why ? whyYou(why, client, app) : on ? t('Vayad sends this one') : t('Vayad can send this one');
  return <li className="planned-text">
    <div className="planned-head"><strong>{t('{day} by {app}', {day: formatDate(message.send_on, 'short'), app})}</strong>
      {message.open && !result && (on || why) && <Badge tone={message.by === 'vayad' ? 'positive' : 'neutral'}>{message.by === 'vayad' ? t('Vayad') : t('You')}</Badge>}</div>
    <p className="planned-by">{said}</p>
    {message.open && !result && <p className="auto-text" dir="auto">{message.text}</p>}
    {message.sms_parts !== null && message.sms_parts > 1 && message.open && <p className="field-hint">{t('This counts as {count, plural, one {# text message} other {# text messages}}.', {count: message.sms_parts})}</p>}
  </li>;
}
