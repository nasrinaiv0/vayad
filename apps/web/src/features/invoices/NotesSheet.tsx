import {useState} from 'react';
import {FileText} from 'lucide-react';
import {Dialog} from '../../components/ui/Dialog';
import {Icon} from '../../components/ui/primitives';
import {TermsPicker} from '../terms/TermsPicker';
import {TERMS_EXAMPLE} from '../terms/terms';

const LIMIT = 1000;

/** Notes, and terms and policies. Ready-made wording can fill the second field, and earlier text can be put back. */
export function NotesSheet({notes, policies, onNotes, onPolicies, onPlans, onClose}: {
  notes: string; policies: string; onNotes: (text: string) => void; onPolicies: (text: string) => void; onPlans: () => void; onClose: () => void;
}) {
  const [picking, setPicking] = useState(false);
  const [earlier, setEarlier] = useState('');
  return <Dialog open live onClose={onClose} title="Notes and terms" size="sm" footer={<button type="button" className="button primary block" onClick={onClose}>Done</button>}>
    <div className="form-stack">
      <label className="field"><span className="field-label">Notes</span>
        <textarea rows={3} value={notes} maxLength={LIMIT} placeholder="Thank you for your business" onChange={event => onNotes(event.target.value)}/></label>
      <label className="field"><span className="field-label">Terms and policies</span>
        <textarea rows={5} value={policies} maxLength={LIMIT} placeholder={TERMS_EXAMPLE} onChange={event => { setEarlier(''); onPolicies(event.target.value); }}/></label>
      <button type="button" className="button secondary block" onClick={() => setPicking(true)}><Icon as={FileText} size={18}/>Choose ready-made terms</button>
      <p role="status" className="field-hint">{earlier && <>Your earlier text was replaced. <button type="button" className="link-button" onClick={() => { onPolicies(earlier); setEarlier(''); }}>Undo</button></>}</p>
    </div>
    <TermsPicker open={picking} onClose={() => setPicking(false)} value={policies} onUnlock={onPlans}
      onUse={text => { setEarlier(policies.trim() && policies !== text ? policies : ''); onPolicies(text); }}/>
  </Dialog>;
}
