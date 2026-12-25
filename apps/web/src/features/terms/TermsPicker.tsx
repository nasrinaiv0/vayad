import {Dialog} from '../../components/ui/Dialog';
import {TERMS} from './terms';

export interface TermsPickerProps {
  open: boolean; onClose: () => void;
  /** The terms in use now, so the matching option is marked. */
  value: string;
  /** The owner pressed "Use this". The text is at most 1000 characters. */
  onUse: (text: string) => void;
}

/** Ready-made terms and policies the owner can use as they are, then edit. General wording, not legal advice. */
export function TermsPicker({open, onClose, value, onUse}: TermsPickerProps) {
  return <Dialog open={open} onClose={onClose} title="Terms & policies" description="General wording, not legal advice.">
    <ul className="terms-options">{TERMS.map(option => <li key={option.id} className="card panel-card">
      <h3>{option.title}</h3><p>{option.text}</p>
      <button type="button" className="button secondary" aria-pressed={value === option.text} onClick={() => { onUse(option.text); onClose(); }}>Use this</button>
    </li>)}</ul>
  </Dialog>;
}
