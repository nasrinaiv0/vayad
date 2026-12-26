import {useState, type FormEvent} from 'react';
import {PanelSkeleton} from '../../components/ui/Skeletons';
import {SaveButton} from '../../components/ui/SaveButton';
import {emptyProfile, useProfile, type BusinessProfile} from '../../lib/profile';
import {TermsPicker} from '../terms/TermsPicker';
import {TERMS_EXAMPLE} from '../terms/terms';
import {ScopeNote} from './SettingsParts';

const MAX = 1000;

/** The owner's own terms, printed on every new invoice. */
export function TermsPolicies() {
  const {state} = useProfile();
  if (state.status === 'loading') return <PanelSkeleton label="Loading your terms" rows={3}/>;
  return <TermsForm profile={state.profile ?? emptyProfile('personal')}/>;
}

function TermsForm({profile}: {profile: BusinessProfile}) {
  const {save} = useProfile();
  const [text, setText] = useState(profile.policies);
  const [choosing, setChoosing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const changed = text.trim() !== profile.policies;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !changed) return;
    setBusy(true);
    const result = await save({...profile, policies: text.trim()});
    setMessage(result === 'saved' ? 'Terms saved.' : 'Saved on this device only. Check your connection and save again.');
    setBusy(false);
  }
  const write = (next: string) => { setText(next); setMessage(''); };

  return <div className="panel-stack">
    <ScopeNote scope="account"/>
    <form className="card panel-card" onSubmit={event => void submit(event)}>
      <label className="field"><span className="field-label">Terms and policies on your invoices</span>
        <textarea rows={9} maxLength={MAX} value={text} aria-describedby="terms-length" placeholder={TERMS_EXAMPLE}
          onChange={event => write(event.target.value)}/></label>
      <p className="field-hint" id="terms-length">{text.length} of {MAX} characters. Printed on every new invoice, and you can change them there.</p>
      <div className="button-row">
        <SaveButton label="Save terms" changed={changed} busy={busy}/>
        <button type="button" className="button secondary" onClick={() => setChoosing(true)}>Choose ready-made wording</button>
      </div>
      <p className="field-hint" role="status">{message}</p>
    </form>
    <p className="fine-print">Ready-made wording is general, not legal advice.</p>
    <TermsPicker open={choosing} onClose={() => setChoosing(false)} value={text} onUse={write}/>
  </div>;
}
