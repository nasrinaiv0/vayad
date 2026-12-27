import {useEffect, useRef, useState} from 'react';
import {FilePicker} from '../../components/ui/FilePicker';
import {prepareDraftLogo, useDraftLogoUrl} from '../../lib/draftLogo';
import {useDraft} from '../../lib/draft';
import {NOT_SAVED, useUnsavedText} from '../../lib/unsaved';

export function DraftSender() {
  const {draftSender, saveDraftSender} = useDraft();
  const {text: value, write: setValue, forget, waiting} = useUnsavedText('sender-name', draftSender);
  const [message, setMessage] = useState(waiting ? NOT_SAVED : '');
  return (
    <form className="card panel-card" onSubmit={event => {
      event.preventDefault();
      const saved = saveDraftSender(value);
      if (saved) forget();
      setMessage(saved ? 'Sender name saved.' : 'This browser couldn’t save the name. Allow storage and try again.');
    }}>
      <label className="field"><span className="field-label">Sender name</span>
        <input value={value} maxLength={80} onChange={event => {setValue(event.target.value); setMessage('');}} placeholder="Your business"/></label>
      <p className="field-hint">Printed at the top of an invoice that has no logo.</p>
      <div><button type="submit" className="button primary">Save sender name</button></div>
      <p className="field-hint" role="status">{message}</p>
    </form>
  );
}

export function DraftBranding() {
  const {draftLogo, saveDraftLogo} = useDraft();
  const [busy, setBusy] = useState(false);
  const [logoMessage, setLogoMessage] = useState('');
  const logo = useDraftLogoUrl(draftLogo);
  const upload = useRef<AbortController | null>(null);
  useEffect(() => () => upload.current?.abort(), []);

  async function replaceLogo(file: File): Promise<boolean> {
    upload.current?.abort();
    const controller = new AbortController();
    upload.current = controller;
    setBusy(true);
    setLogoMessage('');
    try {
      const image = await prepareDraftLogo(file);
      if (controller.signal.aborted) return false;
      const saved = saveDraftLogo(image);
      setLogoMessage(saved ? 'Logo saved.' : 'This browser couldn’t save the logo. Allow storage and try again.');
      return saved;
    } catch {
      if (!controller.signal.aborted) setLogoMessage('Choose a valid PNG up to 2 MB and 2048 × 2048 pixels.');
      return false;
    } finally { if (!controller.signal.aborted) setBusy(false); }
  }

  return (
    <section className="card panel-card" aria-labelledby="draft-logo-title">
      <h3 id="draft-logo-title">Logo</h3>
      <p>Used when your business details have no logo.</p>
      {logo && <img className="draft-brand-logo" src={logo} alt="Your logo"/>}
      <FilePicker label="Choose a PNG logo" accept="image/png" disabled={busy} hint="PNG up to 2 MB and 2048 × 2048 px" onFile={replaceLogo}/>
      {draftLogo && <div><button type="button" className="button secondary" disabled={busy} onClick={() => {
        setLogoMessage(saveDraftLogo('') ? 'Logo removed.' : 'This browser couldn’t remove the logo. Allow storage and try again.');
      }}>Remove logo</button></div>}
      <p className="field-hint" role="status">{logoMessage}</p>
    </section>
  );
}
