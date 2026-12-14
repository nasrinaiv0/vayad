import {useState} from 'react';
import {Upload} from 'lucide-react';
import {Icon} from './primitives';

/**
 * A file chooser that looks like the rest of Vayad. The real input stays in the label (so it is
 * reachable by keyboard and assistive technology) but is visually hidden; the chosen name is shown.
 */
export function FilePicker({label, accept, disabled = false, hint, onFile}: {
  label: string; accept: string; disabled?: boolean; hint: string;
  /** Resolves true when the file was accepted; only then is its name shown as chosen. */
  onFile: (file: File) => Promise<boolean> | boolean;
}) {
  const [name, setName] = useState('');
  return <div className="file-picker">
    <label className={'button secondary file-picker-button' + (disabled ? ' is-disabled' : '')}>
      <Icon as={Upload} size={17}/><span>{label}</span>
      <input type="file" className="visually-hidden" accept={accept} disabled={disabled} onChange={event => {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (!file) return;
        setName('');
        void Promise.resolve(onFile(file)).then(accepted => { if (accepted) setName(file.name); });
      }}/>
    </label>
    <span className="file-picker-name" aria-live="polite">{name || hint}</span>
  </div>;
}
