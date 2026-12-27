import type {components} from '../../schema';

/** The apps whose makers offer a business an official way to send by itself. */
export type Way = components['schemas']['MessageWay']['way'];
export type Provider = components['schemas']['NewAccount']['provider'];

/** Names of companies are never translated. "SMS" is the same everywhere. */
export const WAY_NAME: Record<Way, string> = {telegram: 'Telegram', whatsapp: 'WhatsApp', line: 'LINE', sms: 'SMS'};
export const PROVIDER_NAME: Record<Provider, string> = {telegram: 'Telegram', whatsapp: 'WhatsApp', line: 'LINE', semaphore: 'Semaphore', twilio: 'Twilio'};

/** Telegram first: it is free and works at once. */
export const CHANNEL_ORDER: readonly Way[] = ['telegram', 'whatsapp', 'line', 'sms'];

export const isWay = (value: unknown): value is Way => typeof value === 'string' && Object.hasOwn(WAY_NAME, value);
export const isProvider = (value: unknown): value is Provider => typeof value === 'string' && Object.hasOwn(PROVIDER_NAME, value);
