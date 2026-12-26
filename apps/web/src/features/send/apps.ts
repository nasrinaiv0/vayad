import {Camera, Copy, Mail, MessageCircle, MessageSquare, MessageSquareText, MessagesSquare, Phone, Send, Share2} from 'lucide-react';
import type {IconType} from '../../components/ui/primitives';
import {channelLabel} from '../automation/channels';
import {wayToSend, type Channel, type Device, type Opening, type Reach, type Way} from './links';

/** Where a message can go: one of the apps Vayad knows, any other app through the device's share window, or the clipboard. */
export type Place = Channel | 'share' | 'copy';

/** Neutral icons with the app's name beside them. The marks of other companies have rules of their own. */
const ICONS: Record<Place, IconType> = {email: Mail, whatsapp: MessageCircle, messenger: MessagesSquare, instagram: Camera, viber: Phone,
  telegram: Send, line: MessageSquare, sms: MessageSquareText, share: Share2, copy: Copy};
export const placeIcon = (place: Place): IconType => ICONS[place];
export const placeName = (place: Place): string => place === 'share' ? 'Another app' : place === 'copy' ? 'Copy the message' : channelLabel(place);

/** The one button of a message, so people know what a tap does before they tap. */
export function buttonFor(place: Place, paste: boolean): string {
  switch (place) {
    case 'share': return 'Choose an app';
    case 'copy': return 'Copy the message';
    case 'email': return 'Open your mail app';
    case 'sms': return 'Open your messages';
    default: return paste ? `Copy and open ${channelLabel(place)}` : `Open ${channelLabel(place)}`;
  }
}

/** What Vayad knows afterwards. It never says that something was sent. */
export function openedWith(place: Place): string {
  switch (place) {
    case 'share': return 'Your device handed it over. Vayad can’t see what happens there.';
    case 'copy': return 'The message is copied. Paste it in the app you like.';
    case 'email': return 'Opened in your mail app. Vayad can’t see what happens there.';
    case 'sms': return 'Opened in your messages. Vayad can’t see what happens there.';
    default: return `Opened in ${channelLabel(place)}. Vayad can’t see what happens there.`;
  }
}

/** iPadOS calls itself a Mac, but only a phone or tablet has more than one touch point there. */
export function thisDevice(): Device {
  const {userAgent, maxTouchPoints} = navigator;
  if (/iPhone|iPad|iPod/.test(userAgent) || (userAgent.includes('Macintosh') && maxTouchPoints > 1)) return 'iphone';
  return userAgent.includes('Android') ? 'android' : 'computer';
}

export function wayTo(place: Place, to: Reach, message: {text: string; short: string; subject: string}, device: Device): Way {
  if (place !== 'share' && place !== 'copy') return wayToSend(place, to, message, device);
  return {opening: {href: '', text: message.text, paste: false, pick: true} satisfies Opening};
}

const ALL: readonly Channel[] = ['email', 'whatsapp', 'messenger', 'instagram', 'viber', 'telegram', 'line', 'sms'];
const NOTHING = {text: '', short: '', subject: ''};
export interface Choice {place: Channel; way: 'chat' | 'pick' | 'ask'}

/**
 * Every app that works on this device. The client's own choice comes first, then the apps that open their chat,
 * then those where the person picks the chat, then those that still need a number or a name.
 */
export function choicesFor(to: Reach, preferred: Channel | '', device: Device): readonly Choice[] {
  const rank = {chat: 0, pick: 1, ask: 2};
  const choices = ALL.flatMap((place): Choice[] => {
    const way = wayToSend(place, to, NOTHING, device);
    if ('unavailable' in way) return [];
    return [{place, way: 'missing' in way ? 'ask' : way.opening.pick ? 'pick' : 'chat'}];
  });
  return choices.sort((a, b) => Number(b.place === preferred) - Number(a.place === preferred) || rank[a.way] - rank[b.way]);
}
