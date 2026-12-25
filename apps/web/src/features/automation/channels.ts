import type {components} from '../../schema';

export type Channel = components['schemas']['ChannelState']['channel'];

/** Every app a step can plan its message for, in the order of the service's list. */
export const CHANNELS: ReadonlyArray<{value: Channel; label: string}> = [
  {value: 'email', label: 'Email'}, {value: 'whatsapp', label: 'WhatsApp'}, {value: 'messenger', label: 'Messenger'},
  {value: 'instagram', label: 'Instagram'}, {value: 'viber', label: 'Viber'}, {value: 'telegram', label: 'Telegram'},
  {value: 'line', label: 'LINE'}, {value: 'sms', label: 'Text message'},
];

export const channelLabel = (value: Channel) => CHANNELS.find(c => c.value === value)?.label ?? value;
