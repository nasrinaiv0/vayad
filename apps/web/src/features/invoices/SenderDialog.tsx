import {useId, useState} from 'react';
import {Dialog} from '../../components/ui/Dialog';

/** Every invoice needs a logo or a name at the top, so this asks once before the first review. */
export function SenderDialog({onClose, onName, onLogo}: {onClose: () => void; onName: (name: string) => void; onLogo?: () => void}) {
  const [name, setName] = useState('');
  const form = useId();
  return <Dialog open onClose={onClose} title="Who is this invoice from?" size="sm" description="Your name tops the invoice when there is no logo."
    footer={<button type="submit" form={form} className="button primary block">Continue</button>}>
    <form id={form} className="form-stack" onSubmit={event => { event.preventDefault(); if (name.trim()) onName(name.trim()); }}>
      <label className="field"><span className="field-label">Business name or your name</span>
        <input data-autofocus required pattern=".*\S.*" maxLength={80} autoComplete="organization" value={name} onChange={event => setName(event.target.value)}/></label>
      {onLogo && <button type="button" className="link-button" onClick={onLogo}>Upload a logo instead</button>}
    </form>
  </Dialog>;
}
