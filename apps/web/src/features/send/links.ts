import type {components} from '../../schema';

/**
 * How each app is opened with a reminder in it. Rules from the apps' own pages, December 2026: docs/vayad/message-channels.md.
 * No link can press send, and Vayad never learns whether the person did.
 */
export type Channel = components['schemas']['NewMessage']['channel'];
export type Reach = Pick<components['schemas']['Reach'], 'email' | 'phone' | 'messenger' | 'instagram' | 'telegram'>;
export type Device = 'iphone' | 'android' | 'computer';

export interface Opening {
  href: string;
  /** Exactly what the client would get. */
  text: string;
  /** The link can't carry the text for sure: copy it first, and the person pastes it. */
  paste: boolean;
  /** The person picks the chat in the other app. */
  pick: boolean;
}
export type Missing = 'email' | 'phone' | 'messenger' | 'instagram' | 'telegram';
export type Way = {opening: Opening} | {missing: Missing} | {unavailable: 'phone-only'};

/** Half a letter, left by a careless cut or paste, would make encodeURIComponent throw. */
const safe = (text: string) => encodeURIComponent(text.replace(/\p{Surrogate}/gu, '\uFFFD'));
const digits = (phone: string) => phone.replace(/\D/g, '');
/** Many networks in the Philippines block a personal text that has a link. */
const withoutLinks = (text: string) => text.split('\n').filter(line => !/https?:\/\//i.test(line)).join('\n').replace(/\n{3,}/g, '\n\n').trim();
/** Some Android messaging apps end the text at "&" and lose "+" and "%". */
const plainSigns = (text: string) => text.replace(/\s*&\s*/g, ' and ').replace(/%/g, ' percent').replace(/\+/g, '').replace(/ {2,}/g, ' ');

function sms(phone: string, text: string, device: Device): Way {
  if (device === 'computer') return {unavailable: 'phone-only'};
  const number = digits(phone);
  if (!number) return {missing: 'phone'};
  const sent = number.startsWith('63') ? withoutLinks(text) : text;
  // Apple documents only the number, so on iPhone the text is copied as well.
  if (device === 'iphone') return {opening: {href: `sms:+${number}&body=${safe(sent)}`, text: sent, paste: true, pick: false}};
  const plain = plainSigns(sent);
  return {opening: {href: `sms:+${number}?body=${safe(plain)}`, text: plain, paste: false, pick: false}};
}

export function wayToSend(channel: Channel, to: Reach, message: {text: string; short: string; subject: string}, device: Device): Way {
  const {text, short, subject} = message;
  const open = (href: string, more: Partial<Opening> = {}): Way => ({opening: {href, text, paste: false, pick: false, ...more}});
  switch (channel) {
    case 'email':
      return to.email ? open(`mailto:${safe(to.email).replace(/%40/g, '@')}?subject=${safe(subject)}&body=${safe(text.replace(/\n/g, '\r\n'))}`) : {missing: 'email'};
    case 'whatsapp':
      return open(`https://wa.me/${digits(to.phone)}?text=${safe(text)}`, {pick: !to.phone});
    case 'messenger':
      return to.messenger ? open(`https://m.me/${safe(to.messenger)}`, {paste: true}) : {missing: 'messenger'};
    case 'instagram':
      if (!to.instagram) return {missing: 'instagram'};
      return open(device === 'computer' ? `https://www.instagram.com/${safe(to.instagram)}/` : `https://ig.me/m/${safe(to.instagram)}`, {paste: true});
    case 'viber':
      return open(`viber://forward?text=${safe(short)}`, {text: short, pick: true});
    case 'telegram':
      if (to.telegram) return open(`https://t.me/${safe(to.telegram)}?text=${safe(text)}`);
      return to.phone ? open(`https://t.me/+${digits(to.phone)}?text=${safe(text)}`) : {missing: 'telegram'};
    case 'line':
      return device === 'computer' ? {unavailable: 'phone-only'} : open(`https://line.me/R/share?text=${safe(text)}`, {pick: true});
    case 'sms':
      return sms(to.phone, text, device);
  }
}
