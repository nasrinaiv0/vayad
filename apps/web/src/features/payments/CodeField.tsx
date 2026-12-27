import {useId, useMemo, useRef, useState, type RefObject} from 'react';
import {Camera, ImagePlus, Link} from 'lucide-react';
import {Icon, type IconType} from '../../components/ui/primitives';
import {qrShape} from '../design/scan';
import {aboutCode, readLink, readPicture} from './readPicture';

/** The code Vayad prints: drawn again from its contents, so it stays sharp at any size. */
export function CodePicture({code, name}: {code: string; name: string}) {
  const {size, path} = useMemo(() => qrShape(code), [code]);
  return <svg className="code-picture" viewBox={`-3 -3 ${size + 6} ${size + 6}`} role="img" aria-label={`QR code for ${name || 'this payment method'}`} shapeRendering="crispEdges">
    <path d={path} fill="#000"/></svg>;
}

/** Who a code pays and whether it asks for a set amount, when the code says so itself. */
export function CodeFacts({code}: {code: string}) {
  const {opens, amount} = aboutCode(code);
  return <span className="code-facts"><strong>{opens}</strong>
    {amount && <span>Always asks for {amount}. A code without an amount suits every invoice.</span>}</span>;
}

/** One file input, as a tile. `camera` opens the camera on phones; computers don't show that tile. */
function PictureTile({label, icon, camera = false, disabled, input, onFile}: {
  label: string; icon: IconType; camera?: boolean; disabled: boolean; input?: RefObject<HTMLInputElement | null>; onFile: (file: File | undefined) => void;
}) {
  return <label className={'button secondary file-picker-button code-way' + (camera ? ' code-camera' : '') + (disabled ? ' is-disabled' : '')}><Icon as={icon} size={20}/>
    <span>{label}</span>
    <input ref={input} type="file" accept="image/*" {...(camera ? {capture: 'environment' as const} : {})} className="visually-hidden" disabled={disabled} onChange={event => {
      const file = event.target.files?.[0];
      event.target.value = '';
      onFile(file);
    }}/></label>;
}

/**
 * The QR code of one payment method: read from a picture on this device, or made from a link.
 * `link` is what is typed in the link field, or null while it is closed. The form owns it, so a link that
 * isn't finished is never saved.
 */
export function CodeField({code, link, name, error, onCode, onLink, onError}: {
  code: string | null; link: string | null; name: string; error: string;
  onCode: (code: string | null) => void; onLink: (link: string | null) => void; onError: (error: string) => void;
}) {
  const [reading, setReading] = useState(false);
  const errorId = useId();
  const picture = useRef<HTMLInputElement>(null);

  async function choose(file: File | undefined) {
    if (!file || reading) return;
    setReading(true);
    onError('');
    const result = await readPicture(file);
    setReading(false);
    if (!result.ok) { onError(result.reason); return; }
    onLink(null);
    onCode(result.code);
  }
  function type(text: string) {
    onError('');
    onLink(text);
    onCode(readLink(text));
  }
  function clear() {
    onError('');
    onCode(null);
    onLink(null);
    requestAnimationFrame(() => picture.current?.focus());
  }

  return <div className="code-field" role="group" aria-label="QR code">
    <span className="field-label" aria-hidden="true">QR code <small>optional</small></span>
    {link !== null && <label className="field"><span className="field-label">Payment link</span>
      <input autoFocus inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={500} placeholder="https://example.com" value={link}
        aria-invalid={error ? true : undefined} aria-describedby={error ? errorId : undefined} onChange={event => type(event.target.value)}/></label>}
    {code && <div className="code-preview">
      <CodePicture code={code} name={name}/>
      <div className="code-said" role="status"><CodeFacts code={code}/>
        <button type="button" className="link-button" onClick={clear}>Remove code</button></div>
    </div>}
    {!code && <div className="code-ways">
      <PictureTile label={reading ? 'Reading…' : 'Choose picture'} icon={ImagePlus} disabled={reading} input={picture} onFile={file => void choose(file)}/>
      <PictureTile label="Take photo" icon={Camera} camera disabled={reading} onFile={file => void choose(file)}/>
      {link === null && <button type="button" className="button secondary code-way" disabled={reading} onClick={() => { onError(''); onLink(''); }}><Icon as={Link} size={20}/><span>Paste link</span></button>}
    </div>}
    {error ? <p id={errorId} className="field-error" role="alert">{error}</p>
      : !code && link === null && <p className="field-hint">A photo or screenshot of your code works. It’s read on this device and never uploaded.</p>}
  </div>;
}
