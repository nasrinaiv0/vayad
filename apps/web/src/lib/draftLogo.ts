import {useEffect, useState} from 'react';

const PREFIX = 'data:image/png;base64,';
const MAX_INPUT_BYTES = 2 * 1024 * 1024;
const MAX_STORED_CHARS = 400_000;
const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82];

function isBoundedPng(bytes: Uint8Array, maxSide: number, maxPixels: number): boolean {
  if (bytes.length < 24 || !PNG_SIGNATURE.every((value, index) => bytes[index] === value)) return false;
  const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = header.getUint32(16);
  const height = header.getUint32(20);
  return width > 0 && height > 0 && width <= maxSide && height <= maxSide && width * height <= maxPixels;
}

function storedPng(value: string): Uint8Array<ArrayBuffer> | null {
  if (!value.startsWith(PREFIX) || value.length > MAX_STORED_CHARS) return null;
  try {
    const bytes = Uint8Array.from(atob(value.slice(PREFIX.length)), c => c.charCodeAt(0));
    return isBoundedPng(bytes, 256, 256 * 256) ? bytes : null;
  } catch { return null; }
}

export function isDraftLogo(value: string): boolean { return storedPng(value) !== null; }

/** The stored logo as a Blob, for decoding without an <img> (the production CSP blocks data: images). */
export function draftLogoBlob(value: string): Blob | null {
  const bytes = storedPng(value);
  return bytes ? new Blob([bytes], {type: 'image/png'}) : null;
}

export async function prepareDraftLogo(file: File): Promise<string> {
  if (file.size > MAX_INPUT_BYTES || !isBoundedPng(new Uint8Array(await file.slice(0, 24).arrayBuffer()), 2048, 4_194_304)) {
    throw new Error('Choose a PNG up to 2 MB and 2048 × 2048 pixels.');
  }
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 256 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('This browser could not prepare the logo.');
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const result = canvas.toDataURL('image/png');
    if (!isDraftLogo(result)) throw new Error('This browser could not prepare the logo.');
    return result;
  } finally {
    bitmap.close();
  }
}

export function useDraftLogoUrl(value: string): string | null {
  const [result, setResult] = useState<{value: string; url: string} | null>(null);
  useEffect(() => {
    const blob = draftLogoBlob(value);
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    setResult({value, url});
    return () => URL.revokeObjectURL(url);
  }, [value]);
  return result?.value === value ? result.url : null;
}
