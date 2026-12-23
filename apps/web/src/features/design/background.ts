import {useEffect, useState} from 'react';

const PREFIX = 'data:image/webp;base64,';
const MAX_CHARS = 96_000;
/** A saved draft holds its logo and background together, within one allowance. */
const MAX_IMAGE_CHARS = 400_000;

function storedWebp(value: string): Uint8Array<ArrayBuffer> | null {
  if (!value.startsWith(PREFIX) || value.length > MAX_CHARS) return null;
  try {
    const bytes = Uint8Array.from(atob(value.slice(PREFIX.length)), c => c.charCodeAt(0));
    const tag = (from: number) => String.fromCharCode(...bytes.slice(from, from + 4));
    return bytes.length > 12 && tag(0) === 'RIFF' && tag(8) === 'WEBP' ? bytes : null;
  } catch { return null; }
}

/** A page background prepared by the Vayad service. Nothing else is shown behind an invoice. */
export const isBackground = (value: unknown): value is string => typeof value === 'string' && storedWebp(value) !== null;

export const fitsWithLogo = (background: string, logo: string) => background.length + logo.length <= MAX_IMAGE_CHARS;

/** The production CSP allows blob: images only, so the stored picture is shown through an object URL. */
export function useBackgroundUrl(value: string): string | null {
  const [result, setResult] = useState<{value: string; url: string} | null>(null);
  useEffect(() => {
    const bytes = storedWebp(value);
    if (!bytes) return undefined;
    const url = URL.createObjectURL(new Blob([bytes], {type: 'image/webp'}));
    setResult({value, url});
    return () => URL.revokeObjectURL(url);
  }, [value]);
  return result?.value === value ? result.url : null;
}
