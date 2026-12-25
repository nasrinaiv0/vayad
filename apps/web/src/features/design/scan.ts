import {encode} from 'uqr';
import type {components} from '../../schema';

/**
 * How clients pay a business: names, details and QR codes the owner typed or scanned in. Vayad prints
 * these on an invoice. It never opens a code, moves money or checks an account. The service has the
 * same rules (payment_methods.py); contracts/templates/invoice-cases.json holds the shared cases.
 */
export type PaymentMethod = components['schemas']['PaymentMethod'];
/** What the QR code on an invoice opens. */
export interface ScanTarget { code: string; label: string }

export const MAX_METHODS = 3, MAX_NAME = 40, MAX_DETAILS = 160;
const MAX_URL = 300, MAX_CODE = 500, MAX_INSTRUCTIONS = 1000;
const LINK = /https:\/\/[^\s<>"'`\\]+/i;
const SITE = /^(?:https:\/\/)?((?:[a-z0-9](?:[a-z0-9-]{0,62})\.)+[a-z]{2,24}(?:\/[^\s<>"'`\\]*)?)$/i;
const MERCHANT = /^000201[\x20-\x7e]+6304([0-9A-F]{4})$/;

function httpsUrl(text: string): string | null {
  const trimmed = text.replace(/[.,;:!?)\]}]+$/, '');
  if (trimmed.length > MAX_URL || !/^[\x21-\x7e]+$/.test(trimmed)) return null;
  const host = /^https:\/\/([^/?#]+)/i.exec(trimmed)?.[1] ?? '';
  return host.includes('.') && !host.includes('@') ? 'https://' + trimmed.slice(8) : null;
}

/** The checksum at the end of every merchant QR code (CRC-16/CCITT-FALSE). */
function checksum(text: string): number {
  let sum = 0xffff;
  for (let i = 0; i < text.length; i++) {
    sum ^= text.charCodeAt(i) << 8;
    for (let bit = 0; bit < 8; bit++) sum = (sum & 0x8000 ? sum << 1 ^ 0x1021 : sum << 1) & 0xffff;
  }
  return sum;
}

/**
 * A payment QR code Vayad may print, or null. Accepted: secure links, merchant codes (QR Ph, QRIS,
 * PromptPay, PayNow, DuitNow, Pix and others that follow EMVCo), UPI links and European transfer codes.
 */
export function payCode(text: string): string | null {
  const code = text.trim();
  if (code.length > MAX_CODE || !/^[\x20-\x7e\r\n]+$/.test(code)) return null;
  const merchant = MERCHANT.exec(code);
  if (merchant) return checksum(code.slice(0, -4)) === parseInt(merchant[1] ?? '', 16) ? code : null;
  if (/^https:\/\//i.test(code)) return httpsUrl(code) === code ? code : null;
  return /^upi:\/\/pay\?\S+$/.test(code) || /^BCD\r?\n00[12]\r?\n/.test(code) ? code : null;
}

/** What a merchant code says about itself, so the owner can check they added the right one. */
export function readPayCode(code: string): {name: string; amount: string} {
  const found = {name: '', amount: ''};
  if (!MERCHANT.test(code)) return found;
  for (let at = 0; at + 4 <= code.length;) {
    const size = Number(code.slice(at + 2, at + 4)), value = code.slice(at + 4, at + 4 + size);
    if (!Number.isInteger(size)) break;
    if (code.startsWith('59', at)) found.name = value;
    if (code.startsWith('54', at)) found.amount = value;
    at += 4 + size;
  }
  return found;
}

const clean = (max: number, multiline: boolean) => (value: unknown): value is string => typeof value === 'string' && [...value].length <= max
  && !(multiline ? /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/ : /[\x00-\x1f\x7f]/).test(value);
const isName = clean(MAX_NAME, false), isDetails = clean(MAX_DETAILS, true);

export function isPaymentMethod(value: unknown): value is PaymentMethod {
  if (typeof value !== 'object' || value === null) return false;
  const {name, details, code}: {name?: unknown; details?: unknown; code?: unknown} = value;
  return isName(name) && name !== '' && isDetails(details) && (code == null || (typeof code === 'string' && payCode(code) === code));
}
export const isPaymentMethods = (value: unknown): value is PaymentMethod[] =>
  Array.isArray(value) && value.length <= MAX_METHODS && value.every(isPaymentMethod);

/** The same details as plain text, for pages without QR codes. Links are left out when they don't fit. */
export function methodsText(methods: readonly PaymentMethod[]): string {
  const blocks = methods.map(m => [m.name, m.details.trim()].filter(Boolean).join('\n'));
  let room = MAX_INSTRUCTIONS - [...blocks.join('\n\n')].length;
  return blocks.map((block, i) => {
    const code = methods[i]?.code ?? '', link = code.startsWith('https://') ? code : '';
    if (!link || block.includes(link) || link.length >= room) return block;
    room -= link.length + 1;
    return block + '\n' + link;
  }).join('\n\n');
}

/** The code on an invoice without payment methods: the owner's payment link, or their website. */
export function scanTarget(payment: string, website: string): ScanTarget | null {
  const pay = httpsUrl(LINK.exec(payment)?.[0] ?? '');
  if (pay) return {code: pay, label: 'Scan to pay'};
  const site = SITE.exec(website.trim())?.[1];
  const visit = site ? httpsUrl('https://' + site) : null;
  return visit ? {code: visit, label: 'Scan to visit us'} : null;
}

export interface QrShape { size: number; path: string }
/** The code's dark squares as one path, one row run at a time. */
export function qrShape(text: string): QrShape {
  const {data, size} = encode(text, {ecc: 'M', border: 0, boostEcc: true});
  let path = '';
  data.forEach((row, y) => {
    for (let x = 0; x < size; x++) {
      if (!row[x]) continue;
      const start = x;
      while (x < size && row[x]) x++;
      path += `M${start} ${y}h${x - start}v1h${start - x}z`;
    }
  });
  return {size, path};
}
