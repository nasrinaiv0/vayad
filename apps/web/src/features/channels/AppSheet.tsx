import {useState} from 'react';
import {Dialog} from '../../components/ui/Dialog';
import {t} from '../../lib/i18n';
import {formatDate, localToday} from '../../lib/format';
import {CopyLine} from './CopyLine';
import {appError, disconnectApp, listApps, type ConnectedApp, type MessageApps} from './messageApps';
import {PROVIDER_NAME, WAY_NAME} from './ways';

/** The rest of the setup happens at the service, because only its owner can enter Vayad's address there. */
const NEXT: Partial<Record<ConnectedApp['provider'], string>> = {
  line: t('In LINE Developers, paste this address as the webhook URL, turn on “Use webhook” and press Verify. Reminders wait until then, so that no STOP gets lost.'),
  whatsapp: t('In your app at Meta, enter this address and code under Webhooks and choose “messages”. Then send your number any WhatsApp message. Reminders wait until it arrives, so that no STOP gets lost.'),
  twilio: t('In Twilio, enter this address for incoming messages. Then send your number any text message. Reminders wait until it arrives, so that no STOP gets lost.'),
};
const STATE: Record<ConnectedApp['state'], string> = {ready: t('Ready'), waiting: t('One more step'), reconnect: t('Connect again')};

/** One connected account: what is left to do, and how to end it. */
export function AppSheet({owner, account, onClose, onAgain, onChecked, onDisconnected}: {
  owner: string; account: ConnectedApp; onClose: () => void; onAgain: (() => void) | undefined; onChecked: (apps: MessageApps) => void; onDisconnected: (apps: MessageApps) => void;
}) {
  const [busy, setBusy] = useState<'ending' | 'checking' | null>(null);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const app = WAY_NAME[account.way], {state, provider} = account;
  // Nobody can reply to a sender name. A Messaging Service may have numbers, and only its owner knows.
  const maybe = provider === 'twilio' && account.address.startsWith('MG') ? t('If your Messaging Service has a number, enter this address for incoming messages in Twilio, so that a client’s STOP also reaches Vayad.') : undefined;
  const next = !account.replies_url ? undefined : state === 'waiting' ? NEXT[provider] : maybe;

  async function end() {
    setBusy('ending');
    setError('');
    setNote('');
    try { onDisconnected(await disconnectApp(owner, account.way)); } catch (caught) { setError(appError(caught)); setBusy(null); }
  }
  async function check() {
    setBusy('checking');
    setError('');
    setNote('');
    try {
      const apps = await listApps(owner, AbortSignal.timeout(20_000));
      if (apps.ways.some(({account: found}) => found?.way === account.way && found.state === 'waiting')) setNote(t('Nothing has arrived from {app} yet.', {app}));
      onChecked(apps);
    } catch (caught) { setError(appError(caught)); }
    setBusy(null);
  }
  return <Dialog open size="sm" title={app} busy={busy !== null} onClose={onClose}
    footer={<><p role="alert" className="inline-error">{error}</p><p role="status" className="field-hint">{note}</p><div className="button-row stretch">
      <button type="button" className="button danger" disabled={busy !== null} onClick={() => void end()}>{busy === 'ending' ? t('Disconnecting…') : t('Disconnect')}</button>
      {state === 'waiting' && <button type="button" className="button primary" disabled={busy !== null} onClick={() => void check()}>{busy === 'checking' ? t('Checking…') : t('Check again')}</button>}
      {state === 'reconnect' && onAgain && <button type="button" className="button primary" disabled={busy !== null} onClick={onAgain}>{t('Connect again')}</button>}</div></>}>
    <div className="sheet-content connect-app">
      <dl className="facts">
        <div><dt>{t('Name')}</dt><dd dir="auto">{account.name}</dd></div>
        <div><dt>{t('Account')}</dt><dd dir="ltr">{provider === 'whatsapp' && typeof account.details.number === 'string' ? account.details.number : account.address}</dd></div>
        {account.way === 'sms' && <div><dt>{t('Service')}</dt><dd>{PROVIDER_NAME[provider]}</dd></div>}
        <div><dt>{t('Status')}</dt><dd>{STATE[state]}</dd></div>
        <div><dt>{t('Connected')}</dt><dd>{formatDate(localToday(new Date(account.connected_at)))}</dd></div>
      </dl>
      {state === 'reconnect' && <p className="connect-cost">{t('{app} no longer accepts this access. Your reminders wait, and you can send them yourself.', {app})}</p>}
      {next && <><p className="connect-cost">{next}</p><CopyLine label={t('Address')} value={account.replies_url ?? ''}/></>}
      {next && account.verify_code && <CopyLine label={t('Code')} value={account.verify_code}/>}
      <p className="fine-print">{t('Disconnecting deletes the stored access at once. Your planned reminders stay, and you send them yourself.')}
        {provider !== 'semaphore' && <> {t('If you connect it again, your clients have to say yes again.')}</>}</p>
    </div>
  </Dialog>;
}
