import {payCode, readPayCode} from '../design/scan';

const MAX_BYTES = 25 * 1024 * 1024;
/** Longest side per try. Phone photos read best smaller, and small codes in a big screenshot need the detail. */
const SIDES = [1000, 1800, 500] as const;
const MARGIN = 0.06, TRY_MS = 700;

export type PictureResult = {ok: true; code: string} | {ok: false; reason: string};
/** Codes often hold their link in capitals, which takes fewer squares. The site's name reads the same either way. */
const written = (text: string) => text.trim().replace(/^https:\/\//i, 'https://');
const refuse = (reason: string): PictureResult => ({ok: false, reason});

const NOT_FOUND = 'No QR code found in this picture. Try a closer, sharper one.';
const NOT_A_PICTURE = 'This picture can’t be opened. Try a photo or a screenshot.';

/** The picture on white paper with a light edge, which a code cropped to its border needs. */
function pixels(picture: ImageBitmap, side: number): ImageData | null {
  const scale = Math.min(1, side / Math.max(picture.width, picture.height));
  const width = Math.max(1, Math.round(picture.width * scale)), height = Math.max(1, Math.round(picture.height * scale));
  const edge = Math.round(Math.max(width, height) * MARGIN);
  const canvas = document.createElement('canvas');
  canvas.width = width + 2 * edge;
  canvas.height = height + 2 * edge;
  const context = canvas.getContext('2d', {willReadFrequently: true});
  if (!context) return null;
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(picture, edge, edge, width, height);
  return context.getImageData(0, 0, canvas.width, canvas.height);
}

async function decode(picture: ImageBitmap): Promise<string | null> {
  const {decodeQR} = await import('qr/decode.js').then(module => ({decodeQR: module.default}));
  for (const side of SIDES) {
    const image = pixels(picture, side);
    if (!image) return null;
    try { return decodeQR(image, {effort: 3, timeLimit: TRY_MS}); } catch { /* No code at this size. */ }
  }
  return null;
}

/** Why a code that was read is not one Vayad prints. */
export function whyNot(text: string): string {
  const code = text.trim();
  if (/^http:\/\//i.test(code)) return 'This code opens a link that isn’t secure. Use one that starts with https://';
  if (/^000201/.test(code)) return 'This payment code is damaged. Save it again from your bank or wallet.';
  return 'This isn’t a payment code. Use the one your bank or wallet shows for receiving money.';
}

/** Reads the payment code in a picture on this device. The picture never leaves it. */
export async function readPicture(file: Blob): Promise<PictureResult> {
  if (file.size > MAX_BYTES) return refuse('This picture is too large. Use one up to 25 MB.');
  const picture = await createImageBitmap(file).catch(() => null);
  if (!picture) return refuse(NOT_A_PICTURE);
  try {
    const text = await decode(picture);
    if (text === null) return refuse(NOT_FOUND);
    const code = payCode(written(text));
    return code ? {ok: true, code} : refuse(whyNot(text));
  } catch {
    return refuse('The code reader couldn’t load. Check your connection and try again.');
  } finally { picture.close(); }
}

/** A pasted link, with or without https://, or the text of a payment code. */
export function readLink(text: string): string | null {
  const link = written(text);
  return payCode(link) ?? (/^[a-z][a-z0-9+.-]*:/i.test(link) ? null : payCode('https://' + link));
}

/** What a code says about itself, in one line the owner can check. */
export function aboutCode(code: string): {opens: string; amount: string} {
  const {name, amount} = readPayCode(code);
  if (name) return {opens: `Pays ${name}`, amount};
  if (code.startsWith('https://')) return {opens: 'Opens ' + code.slice(8).replace(/\/$/, ''), amount};
  const payee = code.startsWith('upi://') ? new URLSearchParams(code.slice(code.indexOf('?') + 1)) : null;
  if (payee) return {opens: `Pays ${payee.get('pn') || payee.get('pa') || 'your UPI ID'}`, amount: payee.get('am') ?? ''};
  const transfer = /^BCD\r?\n/.test(code) ? code.split(/\r?\n/) : [];
  return {opens: transfer[5] ? `Pays ${transfer[5]}` : 'Payment code', amount: transfer[7] ?? ''};
}
