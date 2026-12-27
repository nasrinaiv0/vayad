import {useId, useState} from 'react';
import {Check, Copy} from 'lucide-react';
import {Icon} from '../../components/ui/primitives';
import {t} from '../../lib/i18n';
import './copyLine.css';

/** Something to paste elsewhere: its name, the text itself and one button. The text can also be selected by hand. */
export function CopyLine({label, value}: {label: string; value: string}) {
  const id = useId();
  const [state, setState] = useState<'' | 'copied' | 'failed'>('');
  async function copy() {
    try { await navigator.clipboard.writeText(value); setState('copied'); } catch { setState('failed'); }
  }
  return <div className="copy-line">
    <span id={id} className="field-label">{label}</span>
    <output aria-labelledby={id} dir="auto">{value}</output>
    <button type="button" className="button secondary small" aria-describedby={id} onClick={() => void copy()}><Icon as={state === 'copied' ? Check : Copy} size={16}/>{state === 'copied' ? t('Copied') : t('Copy')}</button>
    <span role="status" className={state === 'failed' ? 'field-hint' : 'visually-hidden'}>{state === 'copied' ? t('Copied') : state === 'failed' ? t('Copying isn’t available here. Select the text and copy it yourself.') : ''}</span>
  </div>;
}
