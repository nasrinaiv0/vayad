import {t} from '../../lib/i18n';
import type {PlannedSend, Why} from './messageApps';

/** Why the person sends a reminder themselves, in one short sentence. The names go in as they are. */
export function whyYou(why: Why, client: string, app: string): string {
  switch (why) {
    case 'agreed': case 'off': return t('Not available yet');
    case 'connect': return t('Connect {app} first', {app});
    case 'reconnect': return t('Connect {app} again', {app});
    case 'waiting': return t('Finish setting up {app}', {app});
    case 'country': return t('Automatic reminders aren’t possible in this country');
    case 'phone': return t('Add a phone number for {client}', {client});
    case 'abroad': return t('Semaphore only reaches numbers in the Philippines');
    case 'stopped': return t('{client} stopped these reminders', {client});
    case 'ask': return t('{client} hasn’t said yes yet', {client});
    case 'asked': return t('Waiting for {client} to say yes', {client});
    case 'other_app': return t('{app} has no automatic way', {app});
    case 'past': return t('Its day has passed');
    case 'new': return t('Added after you turned this on');
    case 'business': return t('Add your business name first');
    case 'client_name': return t('Add your client’s name first');
    case 'link': return t('Phone networks block text messages with links or phone numbers');
    case 'test': return t('Semaphore never sends a text that starts with “test”');
  }
}

/** What happened. Accepted is not the same as delivered, and nobody can know more. */
export function resultText(result: NonNullable<PlannedSend['result']>, channel: PlannedSend['channel'], app: string, day: string): string {
  const sms = channel === 'sms';
  switch (result) {
    case 'accepted': return sms ? t('Your SMS service accepted it on {day}', {day}) : t('{app} accepted it on {day}', {app, day});
    case 'claimed': return t('Going out now');
    case 'unknown': return sms ? t('It’s unclear whether this one went out. Check at your SMS service') : t('It’s unclear whether this one went out. Check in {app}', {app});
    case 'refused': return sms ? t('Your SMS service didn’t take this one. You can send it yourself') : t('{app} didn’t take this one. You can send it yourself', {app});
  }
}
