import {useEffect, useState} from 'react';
import {AuthenticatorCode} from '../account/AuthenticatorChallenge';

export interface Setup { factorId: string; key: string; image: string; uri: string }

/**
 * The code to scan, as an address the page may show. The site's security policy allows no `data:` pictures,
 * and the code holds the secret, so it lives in memory only until this closes.
 */
function usePicture(image: string): string {
  const [url, setUrl] = useState('');
  useEffect(() => {
    const svg = image.replace(/^data:image\/svg\+xml;utf-8,/, '');
    if (!svg.trimStart().startsWith('<')) return;
    const next = URL.createObjectURL(new Blob([svg], {type: 'image/svg+xml'}));
    setUrl(next);
    return () => { URL.revokeObjectURL(next); setUrl(''); };
  }, [image]);
  return url;
}

/** Scan, or type the key, then prove it with one code. */
export function AuthenticatorSetup({setup, busy, onVerify, onCancel}: {
  setup: Setup; busy: boolean; onVerify: (code: string) => Promise<void>; onCancel: () => void;
}) {
  const [copied, setCopied] = useState('');
  const picture = usePicture(setup.image);
  // On a phone the app is on the same device, so there is nothing to scan with. A link opens it instead.
  const phone = matchMedia('(pointer: coarse)').matches;

  async function copy() {
    try {
      await navigator.clipboard.writeText(setup.key);
      setCopied('Key copied.');
    } catch {
      setCopied('Select the key and copy it.');
    }
  }

  return <>
    <h2>Set up your authenticator</h2>
    <p>{picture ? 'Scan this code with your authenticator app, or enter the key by hand.' : 'In your authenticator app, add a time-based account named Vayad and enter this key.'} Keep both private.</p>
    {picture && <img className="authenticator-code" src={picture} width={200} height={200} alt="Setup code for your authenticator app"/>}
    <div className="authenticator-row">
      <code className="authenticator-key">{setup.key}</code>
      <button type="button" className="button secondary" onClick={() => void copy()}>Copy key</button>
    </div>
    {phone && setup.uri.startsWith('otpauth://') && <div><a className="button secondary" href={setup.uri}>Open authenticator app</a></div>}
    <p role="status" className="field-hint">{copied}</p>
    <AuthenticatorCode busy={busy} onVerify={onVerify}/>
    <div><button type="button" className="button secondary" disabled={busy} onClick={onCancel}>Cancel setup</button></div>
  </>;
}
