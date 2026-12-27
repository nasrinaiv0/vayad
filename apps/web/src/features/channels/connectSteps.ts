import {t} from '../../lib/i18n';
import type {Provider} from './ways';

export interface ConnectField {name: string; label: string; hint?: string; secret?: boolean; start?: string}
export interface Guide {
  /** What it costs, said first and in plain words. */
  cost: string;
  steps: readonly string[];
  /** Where the first step happens. */
  site: {name: string; url: string};
  fields: readonly ConnectField[];
}

/** What a business does once, in order. Every account is its own, so clients see its name and it pays the service itself. */
export const GUIDE: Record<Provider, Guide> = {
  telegram: {
    cost: t('Telegram is free.'),
    site: {name: 'BotFather', url: 'https://t.me/BotFather'},
    steps: [t('Open BotFather in Telegram and send it /newbot.'), t('Give your bot a name your clients know, such as your business name.'), t('Copy the token BotFather sends you and paste it here.')],
    fields: [{name: 'token', label: t('Bot token'), secret: true}],
  },
  whatsapp: {
    cost: t('Meta charges your business for each reminder. You add a payment method there.'),
    site: {name: 'Meta for Developers', url: 'https://developers.facebook.com/apps/'},
    steps: [t('Create a business app at Meta and add WhatsApp to it. Meta asks to verify your business.'), t('Add a phone number that isn’t used in the WhatsApp app.'),
      t('In WhatsApp Manager, add a utility template with the name and text below, and wait until Meta approves it.'),
      t('Create a permanent access token that may manage and send WhatsApp messages, and paste everything here.')],
    fields: [{name: 'phone_id', label: t('Phone number ID')}, {name: 'token', label: t('Access token'), secret: true}, {name: 'app_secret', label: t('App secret'), secret: true},
      {name: 'template', label: t('Template name'), start: 'vayad_invoice_reminder'}, {name: 'language', label: t('Template language'), hint: t('The code in WhatsApp Manager, such as en or en_US.'), start: 'en'}],
  },
  line: {
    cost: t('LINE sends a number of messages free each month, depending on your plan and country.'),
    site: {name: 'LINE Developers', url: 'https://developers.line.biz/console/'},
    steps: [t('Create a LINE Official Account and turn on the Messaging API in its settings.'), t('In LINE Developers, open that channel and copy its channel secret.'), t('Issue a long-lived channel access token there and paste both here.')],
    fields: [{name: 'token', label: t('Channel access token'), secret: true}, {name: 'secret', label: t('Channel secret'), secret: true}],
  },
  semaphore: {
    cost: t('For numbers in the Philippines. You buy credits at Semaphore, and long messages count as more than one.'),
    site: {name: 'Semaphore', url: 'https://semaphore.co'},
    steps: [t('Create an account at Semaphore and buy credits.'), t('Ask Semaphore to approve your sender name. This can take up to two weeks.'), t('Copy your API key and paste it here with the approved name.')],
    fields: [{name: 'key', label: t('API key'), secret: true}, {name: 'sender', label: t('Sender name'), hint: t('Up to 11 letters and numbers, exactly as approved.')}],
  },
  twilio: {
    cost: t('For numbers in most countries. You pay Twilio for each message, and long messages count as more than one.'),
    site: {name: 'Twilio', url: 'https://console.twilio.com'},
    steps: [t('Create an account at Twilio and buy a number, or register a sender name.'), t('Copy the account SID and the auth token from the console and paste them here.')],
    fields: [{name: 'account', label: t('Account SID')}, {name: 'token', label: t('Auth token'), secret: true}, {name: 'sender', label: t('Number or sender name')}],
  },
};
