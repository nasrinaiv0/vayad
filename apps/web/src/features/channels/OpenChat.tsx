import {useState} from 'react';
import {EmptyState} from '../../components/ui/primitives';
import {t} from '../../lib/i18n';
import {CopyLine} from './CopyLine';
import type {ReminderChoice} from './remindersApi';
import {WAY_NAME} from './ways';

/** Telegram and LINE let a business write only to someone who opened the chat. That is the second half of the client's yes. */
export function OpenChat({data, business, onLook}: {data: ReminderChoice; business: string; onLook: () => Promise<boolean>}) {
  const [checked, setChecked] = useState('');
  const app = WAY_NAME[data.way];

  async function look() {
    setChecked(t('Checking…'));
    try { if (!await onLook()) setChecked(data.code ? t('LINE hasn’t passed on your code yet.') : t('Telegram hasn’t told us that you pressed Start yet.')); }
    catch { setChecked(t('This didn’t work. Check your connection and try again.')); }
  }
  return <>
    <EmptyState level={1} small live title={t('One more step')}>
      {data.code ? t('Add {business} in LINE and send this code there. It works for one day.', {business}) : t('Open the chat with {business} and press Start there.', {business})}</EmptyState>
    {data.code && <CopyLine label={t('Your code')} value={data.code}/>}
    {data.link && <a className="button primary block" href={data.link} target="_blank" rel="noopener noreferrer">{t('Open {app}', {app})}</a>}
    <div className="reminders-check"><button type="button" className="link-button" onClick={() => void look()}>{t('I’ve done this')}</button><p role="status" className="field-hint">{checked}</p></div>
  </>;
}
